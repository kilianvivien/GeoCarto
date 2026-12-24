import type { Annotation } from '@/project/cartoproj';
import { annotationBounds } from './annotationScenes';
import type { EditorView } from './editorView';
import { unionBounds, type Point } from './geometry';

/** Lines through the edges or centers that a drag has snapped to. */
export type Guides = { x?: number; y?: number } | null;

/** Nudge a drag so that the moving objects line up with one that stays put. */
export function smartSnapDelta(
  annotations: Annotation[],
  view: EditorView,
  movingIds: string[],
  delta: Point,
): { delta: Point; guides: Guides } {
  const moving = annotations.filter((annotation) => movingIds.includes(annotation.id));
  const stationary = annotations.filter(
    (annotation) => annotation.visible && !movingIds.includes(annotation.id),
  );
  const movedBounds = unionBounds(
    moving.map((annotation) => {
      const base = annotationBounds(annotation, view);
      return {
        left: base.left + delta.x,
        right: base.right + delta.x,
        top: base.top + delta.y,
        bottom: base.bottom + delta.y,
        centerX: base.centerX + delta.x,
        centerY: base.centerY + delta.y,
      };
    }),
  );
  if (!movedBounds) return { delta, guides: null };
  const tolerance = 6;
  let snapX = delta.x;
  let snapY = delta.y;
  let guideX: number | undefined;
  let guideY: number | undefined;
  const movingX = [movedBounds.left, movedBounds.centerX, movedBounds.right];
  const movingY = [movedBounds.top, movedBounds.centerY, movedBounds.bottom];
  for (const target of stationary.map((annotation) => annotationBounds(annotation, view))) {
    for (const sourceX of movingX) {
      for (const targetX of [target.left, target.centerX, target.right]) {
        const diff = targetX - sourceX;
        if (Math.abs(diff) <= tolerance) {
          snapX += diff;
          guideX = targetX;
        }
      }
    }
    for (const sourceY of movingY) {
      for (const targetY of [target.top, target.centerY, target.bottom]) {
        const diff = targetY - sourceY;
        if (Math.abs(diff) <= tolerance) {
          snapY += diff;
          guideY = targetY;
        }
      }
    }
  }
  return {
    delta: { x: snapX, y: snapY },
    guides: guideX !== undefined || guideY !== undefined ? { x: guideX, y: guideY } : null,
  };
}
