import { useRef, useState } from 'react';
import { useDocumentStore } from '@/state/documentStore';
import { useToolStore } from '@/state/toolStore';
import { annotationBounds } from './annotationScenes';
import type { EditorView } from './editorView';
import { boundsIntersect, boundsOf, type Point } from './geometry';

type StagePointer = React.PointerEvent<HTMLDivElement>;

export interface Marquee {
  box: { x: number; y: number; width: number; height: number } | null;
  press: (event: StagePointer) => void;
  move: (event: StagePointer) => void;
  lift: (event: StagePointer) => void;
  cancel: () => void;
}

/** Selecting by dragging a box; Shift adds to the selection, Alt takes away. */
export function useMarquee(view: EditorView, stagePointFromClient: (clientX: number, clientY: number) => Point): Marquee {
  const [drag, setDrag] = useState<{ start: Point; end: Point } | null>(null);
  const pointerRef = useRef<number | null>(null);
  const box = drag && {
    x: Math.min(drag.start.x, drag.end.x),
    y: Math.min(drag.start.y, drag.end.y),
    width: Math.abs(drag.end.x - drag.start.x),
    height: Math.abs(drag.end.y - drag.start.y),
  };

  const cancel = () => {
    pointerRef.current = null;
    setDrag(null);
  };

  return {
    box,
    press: (event) => {
      if (pointerRef.current !== null) return;
      const point = stagePointFromClient(event.clientX, event.clientY);
      pointerRef.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ start: point, end: point });
    },
    move: (event) => {
      if (pointerRef.current !== event.pointerId) return;
      const end = stagePointFromClient(event.clientX, event.clientY);
      setDrag((current) => current && { ...current, end });
    },
    lift: (event) => {
      if (pointerRef.current !== event.pointerId) return;
      event.currentTarget.releasePointerCapture(event.pointerId);
      cancel();
      if (!box) return;
      const { project, selectedAnnotationIds, setSelectedAnnotations } = useDocumentStore.getState();
      const area = boundsOf(box);
      const hits = project.annotations
        .filter((annotation) => annotation.visible && boundsIntersect(annotationBounds(annotation, view), area))
        .map((annotation) => annotation.id);
      if (event.metaKey || event.ctrlKey || event.shiftKey) {
        const next = new Set(selectedAnnotationIds);
        for (const id of hits) {
          if (event.altKey) next.delete(id);
          else next.add(id);
        }
        setSelectedAnnotations([...next]);
      } else {
        setSelectedAnnotations(hits);
      }
      useToolStore.getState().setActiveTool('move');
    },
    cancel,
  };
}
