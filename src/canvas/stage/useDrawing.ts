import { useEffect, useRef, useState } from 'react';
import type { Annotation } from '@/project/cartoproj';
import { useDocumentStore } from '@/state/documentStore';
import { toolToAnnotationKind, useToolStore } from '@/state/toolStore';
import { createAnnotation } from '@/tools/annotationFactory';
import type { EditorView } from './editorView';
import { pointerGeo, snapToGrid, type Point } from './geometry';
import { pickImageFile } from './pickImage';

interface Draft {
  position: Point;
  geoAnchor: [number, number] | null;
  /** Points placed so far, relative to `position`. */
  points: number[];
  /** Where the pointer is now, while it is not yet a point. */
  preview: Point | null;
}

/** A shape that takes several clicks, before it becomes an annotation. */
export type ShapeDraft =
  | (Draft & { kind: 'polygon' | 'arrow' })
  | (Draft & { kind: 'measurement'; geoPoints: [number, number][] });

export interface Drawing {
  draft: ShapeDraft | null;
  /** A click on empty canvas with a drawing tool. */
  place: (pointer: Point) => void;
  preview: (pointer: Point) => void;
  /** Finish a polygon or a measurement that has enough points. */
  finish: () => boolean;
}

const backToMoveTool = () => useToolStore.getState().setActiveTool('move');

/** The new annotation for a tool, where the pointer is, in the current style. */
function newAnnotation(kind: Annotation['kind'], position: Point, view: EditorView): Annotation {
  const { defaultAnchorMode, defaultStyle } = useToolStore.getState();
  // Rulers and comments are about a place, whatever the default says.
  const anchorMode = kind === 'measurement' || kind === 'comment' ? 'map' : defaultAnchorMode;
  return createAnnotation({
    kind,
    anchorMode,
    position,
    geoAnchor: anchorMode === 'map' ? pointerGeo(view.projection, position) : null,
    style: defaultStyle,
  });
}

/** Ask for a picture, then place it at most 320 pixels across. */
async function placeImage(annotation: Annotation): Promise<void> {
  const picked = await pickImageFile();
  if (!picked) return;
  if (annotation.kind === 'image') {
    const scale = 320 / Math.max(picked.width, picked.height);
    useDocumentStore.getState().addAnnotation({
      ...annotation,
      src: picked.dataUrl,
      width: picked.width * scale,
      height: picked.height * scale,
      naturalWidth: picked.width,
      naturalHeight: picked.height,
    });
  }
  backToMoveTool();
}

export function useDrawing(view: EditorView, onComment: (id: string) => void): Drawing {
  const [draft, setDraft] = useState<ShapeDraft | null>(null);
  // Events can arrive between two renders: a move right after Escape must not
  // bring the cancelled shape back. So handlers read and write the draft here.
  const draftRef = useRef<ShapeDraft | null>(null);

  const show = (next: ShapeDraft | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const place = (rawPointer: Point) => {
    const { activeTool, defaultAnchorMode, gridSnapEnabled, gridSpacing } = useToolStore.getState();
    const { addAnnotation } = useDocumentStore.getState();
    const current = draftRef.current;
    const pointer = snapToGrid(rawPointer, gridSnapEnabled, gridSpacing);

    if (activeTool === 'ruler') {
      const geo = pointerGeo(view.projection, rawPointer);
      if (!geo) return;
      show(
        current?.kind === 'measurement'
          ? {
              ...current,
              points: [...current.points, rawPointer.x - current.position.x, rawPointer.y - current.position.y],
              geoPoints: [...current.geoPoints, geo],
              preview: null,
            }
          : { kind: 'measurement', position: rawPointer, geoAnchor: geo, points: [0, 0], geoPoints: [geo], preview: null },
      );
      return;
    }

    const kind = toolToAnnotationKind(activeTool);
    // A brush stroke is drawn by dragging (see `useBrush`), not by clicking.
    if (!kind || activeTool === 'paint') return;

    if (kind === 'image') {
      void placeImage(newAnnotation(kind, pointer, view));
      return;
    }

    if (kind === 'arrow' || kind === 'polygon') {
      const geoAnchor = defaultAnchorMode === 'map' ? pointerGeo(view.projection, pointer) : null;
      if (current?.kind !== kind) {
        show({ kind, position: pointer, geoAnchor, points: [0, 0], preview: null });
        return;
      }
      const points = [...current.points, pointer.x - current.position.x, pointer.y - current.position.y];
      if (kind === 'polygon') {
        show({ ...current, points, preview: null });
        return;
      }
      // The second click ends an arrow; a double click on one spot draws none.
      if (Math.hypot(points[2], points[3]) >= 4) {
        const { position, geoAnchor: anchor } = current;
        addAnnotation({ ...newAnnotation('arrow', position, view), geoAnchor: anchor, points } as Annotation);
      }
      show(null);
      backToMoveTool();
      return;
    }

    const annotation = newAnnotation(kind, pointer, view);
    addAnnotation(annotation);
    if (kind === 'comment') onComment(annotation.id);
    backToMoveTool();
  };

  const finish = (): boolean => {
    const draft = draftRef.current;
    if (!draft || draft.kind === 'arrow') return false;
    const { kind, position, geoAnchor, points } = draft;
    if (points.length < (kind === 'polygon' ? 6 : 4)) return false;
    const annotation = newAnnotation(kind, position, view);
    const geometry = draft.kind === 'measurement' ? { points, geoPoints: draft.geoPoints } : { points };
    useDocumentStore.getState().addAnnotation({ ...annotation, geoAnchor, ...geometry } as Annotation);
    show(null);
    return true;
  };

  const pressKey = (event: KeyboardEvent) => {
    if (!draftRef.current) return;
    if (event.key === 'Escape') show(null);
    const kind = draftRef.current?.kind;
    if (event.key !== 'Enter' || !finish()) return;
    event.preventDefault();
    // Enter keeps the polygon tool, to draw the next one.
    if (kind === 'measurement') backToMoveTool();
  };
  const pressKeyRef = useRef(pressKey);
  useEffect(() => {
    pressKeyRef.current = pressKey;
  });
  // Attached once. The app's own Escape shortcut comes first and can render the
  // stage again, and a listener replaced meanwhile would miss the key.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => pressKeyRef.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return {
    draft,
    place,
    preview: (pointer) => {
      const current = draftRef.current;
      if (!current) return;
      const { gridSnapEnabled, gridSpacing } = useToolStore.getState();
      // Rulers measure the ground, not the grid.
      show({ ...current, preview: snapToGrid(pointer, gridSnapEnabled && current.kind !== 'measurement', gridSpacing) });
    },
    finish: () => {
      const finished = finish();
      if (finished) backToMoveTool();
      return finished;
    },
  };
}
