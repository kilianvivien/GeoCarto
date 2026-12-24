import { useMemo } from 'react';
import { useViewportStore } from '@/state/viewportStore';
import { metersPerPixel } from '@/style/furniture';
import type { CanvasProjection } from '../canvasProjection';
import { useMapInstance } from '../mapInstance';

/** What the annotations need to know about the map. A new object whenever it moves. */
export interface EditorView {
  projection: CanvasProjection | null;
  metersPerPixel: number | null;
  bearing: number;
}

export function useEditorView(size: { width: number; height: number }): EditorView {
  const map = useMapInstance((s) => s.map);
  const projection = useMapInstance((s) => s.projection);
  const viewport = useViewportStore((s) => s.viewport);
  return useMemo(
    () => ({ projection, metersPerPixel: map ? metersPerPixel(map) : null, bearing: map?.getBearing() ?? 0 }),
    // The map object stays the same while it moves and resizes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [map, projection, viewport, size.width, size.height],
  );
}
