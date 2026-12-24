import type { FeatureCollection, Geometry } from 'geojson';

/**
 * Above these a layer still works, but dragging, restyling, and saving get
 * noticeably slow; the import asks before adding it. The reference 10 MB file
 * (36,507 features, 186,203 coordinates) stays below on purpose.
 */
export const HEAVY_COORDINATES = 250_000;
export const HEAVY_FEATURES = 100_000;
/** What "Simplify" aims for. */
export const SIMPLIFIED_COORDINATES = 150_000;

export interface Complexity {
  features: number;
  coordinates: number;
  /** Coordinates on lines and polygon outlines: the only ones simplification can remove. */
  outline: number;
}

function countPositions(coordinates: unknown): number {
  if (!Array.isArray(coordinates) || coordinates.length === 0) return 0;
  if (typeof coordinates[0] === 'number') return 1;
  if (Array.isArray(coordinates[0]) && typeof coordinates[0][0] === 'number') return coordinates.length;
  return coordinates.reduce((sum: number, part) => sum + countPositions(part), 0);
}

export function measureComplexity(data: FeatureCollection): Complexity {
  const result: Complexity = { features: data.features.length, coordinates: 0, outline: 0 };
  const add = (geometry: Geometry | null) => {
    if (!geometry) return;
    if (geometry.type === 'GeometryCollection') return geometry.geometries.forEach(add);
    const count = countPositions(geometry.coordinates);
    result.coordinates += count;
    if (geometry.type !== 'Point' && geometry.type !== 'MultiPoint') result.outline += count;
  };
  for (const feature of data.features) add(feature.geometry);
  return result;
}

export const isHeavy = ({ features, coordinates }: Complexity): boolean =>
  coordinates > HEAVY_COORDINATES || features > HEAVY_FEATURES;

/** Whether removing outline points would make a real difference. */
export const canSimplify = ({ coordinates, outline }: Complexity): boolean =>
  coordinates > HEAVY_COORDINATES && outline > coordinates / 2;
