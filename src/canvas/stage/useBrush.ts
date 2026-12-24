import { useRef, useState } from 'react';
import { useLocale } from '@/i18n/useLocale';
import { useDocumentStore } from '@/state/documentStore';
import { useToolStore } from '@/state/toolStore';
import { normalizePressure } from '@/style/brushStroke';
import { createAnnotation } from '@/tools/annotationFactory';
import type { EditorView } from './editorView';
import { pointerGeo, type Point } from './geometry';

export interface FreehandDraft {
  position: Point;
  geoAnchor: [number, number] | null;
  points: number[];
  /**
   * Pen pressure per point, recorded only for strokes started by a stylus.
   * Empty for mouse/touch strokes — those commit without a pressure profile.
   */
  pressures: number[];
}

type StagePointer = React.PointerEvent<HTMLDivElement>;

export interface Brush {
  draft: FreehandDraft | null;
  press: (event: StagePointer) => void;
  /** These two return whether the pointer belongs to a stroke. */
  move: (event: StagePointer) => boolean;
  lift: (event: StagePointer) => boolean;
  cancel: () => void;
}

/** Freehand strokes: drawn by dragging, with Apple Pencil pressure and palm rejection. */
export function useBrush(view: EditorView, stagePointFromClient: (clientX: number, clientY: number) => Point): Brush {
  const [draft, setDraft] = useState<FreehandDraft | null>(null);
  // Several samples can arrive between two renders, so the stroke lives here.
  const draftRef = useRef<FreehandDraft | null>(null);
  const pointerRef = useRef<number | null>(null);

  const show = (next: FreehandDraft | null) => {
    draftRef.current = next;
    setDraft(next);
  };

  const append = (clientX: number, clientY: number, pressure: number | null) => {
    const current = draftRef.current;
    if (!current) return;
    const point = stagePointFromClient(clientX, clientY);
    const { points, pressures } = current;
    const recordsPressure = pressures.length > 0;
    const nextX = point.x - current.position.x;
    const nextY = point.y - current.position.y;
    const dx = nextX - points[points.length - 2];
    const dy = nextY - points[points.length - 1];
    // Skip nearly-stationary samples to keep the stored stroke light. Pen
    // strokes sample finer — the pressure profile needs the detail.
    if (dx * dx + dy * dy < (recordsPressure ? 4 : 16)) return;
    show({
      ...current,
      points: [...points, nextX, nextY],
      // Keep one pressure per point; a missing sample (e.g. pointerup reports
      // pressure 0) reuses the previous one.
      pressures: recordsPressure ? [...pressures, pressure ?? pressures[pressures.length - 1]] : pressures,
    });
  };

  const cancel = () => {
    pointerRef.current = null;
    show(null);
  };

  return {
    draft,
    press: (event) => {
      // A stroke is in progress. A pen landing takes the stroke over from
      // what was almost certainly a palm touch; any other extra pointer
      // is ignored.
      if (pointerRef.current !== null && event.pointerType !== 'pen') return;
      const position = stagePointFromClient(event.clientX, event.clientY);
      pointerRef.current = event.pointerId;
      event.currentTarget.setPointerCapture(event.pointerId);
      show({
        position,
        geoAnchor: useToolStore.getState().defaultAnchorMode === 'map' ? pointerGeo(view.projection, position) : null,
        points: [0, 0],
        pressures: event.pointerType === 'pen' ? [normalizePressure(event.pressure)] : [],
      });
    },
    move: (event) => {
      if (pointerRef.current !== event.pointerId) return false;
      if (event.pointerType !== 'pen') {
        append(event.clientX, event.clientY, null);
        return true;
      }
      // Pens report far faster than the frame rate; the coalesced events
      // carry the in-between samples the pressure profile needs.
      const native = event.nativeEvent;
      const coalesced = typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : [];
      for (const sample of coalesced.length > 0 ? coalesced : [native]) {
        append(sample.clientX, sample.clientY, normalizePressure(sample.pressure));
      }
      return true;
    },
    lift: (event) => {
      if (pointerRef.current !== event.pointerId) return false;
      event.currentTarget.releasePointerCapture(event.pointerId);
      // pointerup reports pressure 0 — the last real sample stands in for it.
      append(event.clientX, event.clientY, null);
      const stroke = draftRef.current;
      cancel();
      const { defaultAnchorMode, defaultStyle, setActiveTool } = useToolStore.getState();
      if (stroke && stroke.points.length >= 4) {
        const annotation = createAnnotation({
          kind: 'line',
          anchorMode: defaultAnchorMode,
          position: stroke.position,
          geoAnchor: stroke.geoAnchor,
          style: defaultStyle,
        });
        if (annotation.kind === 'line') {
          useDocumentStore.getState().addAnnotation({
            ...annotation,
            name: useLocale.getState().t('annotation.brushStroke'),
            lineRole: 'brush',
            points: stroke.points,
            pressures: stroke.pressures.length >= 2 ? stroke.pressures : undefined,
          });
        }
      }
      setActiveTool('move');
      return true;
    },
    cancel,
  };
}
