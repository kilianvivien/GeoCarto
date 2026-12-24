import { useRef, useState } from 'react';
import type { KonvaEventObject } from 'konva/lib/Node';
import type { Annotation } from '@/project/cartoproj';
import { annotationOrigin } from '@/render/annotations';
import { useDocumentStore } from '@/state/documentStore';
import { useToolStore } from '@/state/toolStore';
import type { EditorView } from './editorView';
import { normalizeDragPosition, snapToGrid, type Point } from './geometry';
import { smartSnapDelta, type Guides } from './smartGuides';

export interface AnnotationDrag {
  guides: Guides;
  start: (annotation: Annotation, groupIds: string[]) => void;
  move: (annotation: Annotation, event: KonvaEventObject<DragEvent>) => void;
  end: (annotation: Annotation, event: KonvaEventObject<DragEvent>) => void;
}

/** Dragging one annotation moves the whole selection, snapping on the way. */
export function useAnnotationDrag(view: EditorView): AnnotationDrag {
  const [guides, setGuides] = useState<Guides>(null);
  const startsRef = useRef<Record<string, Point>>({});

  const deltaOf = (annotation: Annotation, event: KonvaEventObject<DragEvent>) => {
    const from = startsRef.current[annotation.id];
    return from && { from, delta: { x: event.target.x() - from.x, y: event.target.y() - from.y } };
  };

  return {
    guides,
    start: (annotation, groupIds) => {
      const { project, selectedAnnotationIds, setSelectedAnnotations } = useDocumentStore.getState();
      const ids = selectedAnnotationIds.includes(annotation.id) ? selectedAnnotationIds : groupIds;
      setSelectedAnnotations(ids);
      startsRef.current = Object.fromEntries(
        project.annotations
          .filter((item) => ids.includes(item.id))
          .map((item) => [item.id, annotationOrigin(item, view.projection)]),
      );
    },
    move: (annotation, event) => {
      const drag = deltaOf(annotation, event);
      if (!drag) return;
      const { from } = drag;
      let { delta } = drag;
      const { gridSnapEnabled, gridSpacing, smartGuidesEnabled } = useToolStore.getState();
      if (gridSnapEnabled) {
        const snapped = snapToGrid({ x: from.x + delta.x, y: from.y + delta.y }, true, gridSpacing);
        delta = { x: snapped.x - from.x, y: snapped.y - from.y };
      }
      if (smartGuidesEnabled) {
        const { annotations } = useDocumentStore.getState().project;
        const snapped = smartSnapDelta(annotations, view, Object.keys(startsRef.current), delta);
        delta = snapped.delta;
        setGuides(snapped.guides);
      } else setGuides(null);
      event.target.position({ x: from.x + delta.x, y: from.y + delta.y });
    },
    end: (annotation, event) => {
      const drag = deltaOf(annotation, event);
      if (!drag) return;
      const { project, moveAnnotations } = useDocumentStore.getState();
      moveAnnotations(
        Object.entries(startsRef.current).map(([id, from]) => ({
          id,
          ...normalizeDragPosition(project.annotations.find((item) => item.id === id) ?? annotation, view.projection, {
            x: from.x + drag.delta.x,
            y: from.y + drag.delta.y,
          }),
        })),
      );
      startsRef.current = {};
      setGuides(null);
    },
  };
}
