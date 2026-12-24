import type { FeatureCollection } from 'geojson';
import { feature } from 'topojson-client';
import { topology } from 'topojson-server';
import { presimplify, quantile, simplify } from 'topojson-simplify';

/**
 * Reduce the outline detail of a dataset to roughly `keep` (0–1) of its points,
 * dropping the visually least important first. Borders shared by neighbours are
 * simplified once, as one line, so no gaps or overlaps open between areas.
 * Every feature is kept, with its id and properties. Worker-safe.
 */
export function simplifyCollection(data: FeatureCollection, keep: number): FeatureCollection {
  const weighted = presimplify(topology({ layer: data }) as unknown as Parameters<typeof presimplify>[0]);
  const simplified = simplify(weighted, quantile(weighted, Math.min(1, Math.max(0, keep))));
  return feature(simplified, simplified.objects.layer) as unknown as FeatureCollection;
}
