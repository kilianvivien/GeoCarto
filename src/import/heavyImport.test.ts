import type { FeatureCollection, Polygon } from 'geojson';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canSimplify, isHeavy, measureComplexity } from './complexity';
import { featureCollectionToLayer } from './geojson';
import { reviewHeavyLayer, useHeavyImport } from './heavyImport';
import { simplifyCollection } from './simplify';

/** Two squares side by side whose shared border is a wiggly line of `n` points. */
function neighbours(n: number): FeatureCollection<Polygon> {
  const border = Array.from({ length: n }, (_, i) => {
    const y = i / (n - 1);
    return [Math.sin(i * 1.7) * 0.01 + Math.sin(y * 6) * 0.1, y];
  });
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', id: 'west', properties: { name: 'West' }, geometry: { type: 'Polygon', coordinates: [[[-1, 0], ...border, [-1, 1], [-1, 0]]] } },
      { type: 'Feature', id: 'east', properties: { name: 'East' }, geometry: { type: 'Polygon', coordinates: [[...border, [1, 1], [1, 0], border[0]]] } },
    ],
  };
}

const points = (n: number): FeatureCollection => ({
  type: 'FeatureCollection',
  features: Array.from({ length: n }, (_, i) => ({
    type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [(i % 360) - 180, (i % 170) - 85] },
  })),
});

afterEach(() => useHeavyImport.setState({ request: null, answer: () => {} }));

describe('import complexity', () => {
  it('counts coordinates in every geometry type', () => {
    const data: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: null as never },
        { type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: [[0, 0], [1, 1]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'MultiPolygon', coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], []] } },
        { type: 'Feature', properties: {}, geometry: { type: 'GeometryCollection', geometries: [{ type: 'Point', coordinates: [0, 0] }, { type: 'LineString', coordinates: [[0, 0], [1, 1]] }] } },
      ],
    };
    expect(measureComplexity(data)).toEqual({ features: 4, coordinates: 9, outline: 6 });
  });

  it('offers simplification only where outlines are the problem', () => {
    expect(isHeavy({ features: 36_507, coordinates: 186_203, outline: 186_203 })).toBe(false);
    expect(isHeavy({ features: 120_000, coordinates: 120_000, outline: 0 })).toBe(true);
    expect(canSimplify({ features: 300_000, coordinates: 300_000, outline: 0 })).toBe(false);
    expect(canSimplify({ features: 100, coordinates: 300_000, outline: 300_000 })).toBe(true);
  });
});

describe('simplifyCollection', () => {
  it('thins outlines to the requested share and keeps shared borders identical', () => {
    const before = neighbours(2001);
    const after = simplifyCollection(before, 0.1) as FeatureCollection<Polygon>;
    const ratio = measureComplexity(after).coordinates / measureComplexity(before).coordinates;
    expect(ratio).toBeGreaterThan(0.08);
    expect(ratio).toBeLessThan(0.12);
    expect(after.features.map(({ id, properties }) => [id, properties])).toEqual([['west', { name: 'West' }], ['east', { name: 'East' }]]);

    const interior = (index: number) =>
      after.features[index].geometry.coordinates[0].filter(([x]) => Math.abs(x) < 0.5).map(String);
    // Same vertices on both sides of the border: no gap, no overlap.
    expect(new Set(interior(0))).toEqual(new Set(interior(1)));
    expect(new Set(interior(0)).size).toBeGreaterThan(50);
  });

  it('keeps every feature, even ones too small to survive', () => {
    const data = neighbours(501);
    data.features.push({ type: 'Feature', id: 'islet', properties: {}, geometry: { type: 'Polygon', coordinates: [[[5, 5], [5.0001, 5], [5.0001, 5.0001], [5, 5.0001], [5, 5]]] } });
    const after = simplifyCollection(data, 0.02);
    expect(after.features.map(({ id }) => id)).toEqual(['west', 'east', 'islet']);
    expect((after.features[2].geometry as Polygon).coordinates[0].length).toBeGreaterThanOrEqual(4);
  });
});

describe('reviewHeavyLayer', () => {
  it('adds ordinary layers without asking', async () => {
    const layer = featureCollectionToLayer('Small', neighbours(50));
    await expect(reviewHeavyLayer(layer)).resolves.toBe(layer);
    expect(useHeavyImport.getState().request).toBeNull();
  });

  it('asks about a heavy layer and does what the user chose', async () => {
    const layer = featureCollectionToLayer('Communes', neighbours(150_000));
    const review = async (choice: 'keep' | 'skip' | 'simplify') => {
      const pending = reviewHeavyLayer(layer);
      await vi.waitFor(() => expect(useHeavyImport.getState().request).toMatchObject({ layer: 'Communes', canSimplify: true }));
      useHeavyImport.getState().answer(choice);
      return pending;
    };
    expect(await review('keep')).toBe(layer);
    expect(await review('skip')).toBeNull();
    const simplified = await review('simplify');
    expect(isHeavy(measureComplexity(simplified!.data))).toBe(false);
    expect(simplified).toMatchObject({ id: layer.id, name: 'Communes', featureCount: 2 });
  });

  it('does not offer simplification for a cloud of points', async () => {
    const pending = reviewHeavyLayer(featureCollectionToLayer('Trees', points(110_000)));
    await vi.waitFor(() => expect(useHeavyImport.getState().request).toMatchObject({ canSimplify: false }));
    useHeavyImport.getState().answer('skip');
    await expect(pending).resolves.toBeNull();
  });
});
