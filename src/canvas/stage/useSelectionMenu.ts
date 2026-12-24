import { useCallback, useEffect, useRef, useState } from 'react';
import type { KonvaEventObject } from 'konva/lib/Node';
import { useDocumentStore } from '@/state/documentStore';
import { useMapInstance } from '../mapInstance';
import { openFeatureMenuAtPoint } from '../openFeatureMenu';
import type { Point } from './geometry';
import { isDirectPointer, LONG_PRESS_MS, LONG_PRESS_SLOP_PX } from './pointer';

export interface SelectionMenuControls {
  menu: { x: number; y: number; ids: string[] } | null;
  open: (event: KonvaEventObject<MouseEvent>, ids?: string[]) => void;
  close: () => void;
  beginLongPress: (event: MouseEvent | PointerEvent, ids?: string[]) => void;
  /** Forget a long press once the finger has traveled too far to be holding still. */
  trackLongPress: (client: Point) => void;
  cancelLongPress: () => void;
  /** True exactly once, for the tap that ends a long press. */
  consumeSuppressedClick: () => boolean;
  allowClicks: () => void;
}

/** The selection's context menu, by right click or by holding a finger or pencil still. */
export function useSelectionMenu(
  containerRef: React.RefObject<HTMLDivElement | null>,
  stagePointFromClient: (clientX: number, clientY: number) => Point,
): SelectionMenuControls {
  const [menu, setMenu] = useState<SelectionMenuControls['menu']>(null);
  const selectedAnnotationIds = useDocumentStore((s) => s.selectedAnnotationIds);
  const lastMultiSelectionRef = useRef<string[]>([]);
  const longPressRef = useRef<{ timer: number; x: number; y: number } | null>(null);
  // Lifting the finger after a long press fires a tap, which the tools must not see.
  const suppressNextClickRef = useRef(false);

  useEffect(() => {
    if (selectedAnnotationIds.length > 1) lastMultiSelectionRef.current = selectedAnnotationIds;
  }, [selectedAnnotationIds]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, [menu]);

  const cancelLongPress = useCallback(() => {
    if (longPressRef.current === null) return;
    window.clearTimeout(longPressRef.current.timer);
    longPressRef.current = null;
  }, []);

  const openAt = (client: Point, ids?: string[]) => {
    const { selectedAnnotationIds: current, setSelectedAnnotations } = useDocumentStore.getState();
    const last = lastMultiSelectionRef.current;
    const touches = (selection: string[]) => selection.length > 1 && Boolean(ids?.some((id) => selection.includes(id)));
    // A press on one of several selected objects is about all of them, even
    // when that very press has just narrowed the selection down to it.
    const menuIds = touches(current) ? current : current.length <= 1 && touches(last) ? last : (ids ?? current);
    if (menuIds.length) setSelectedAnnotations(menuIds);
    const rect = containerRef.current?.getBoundingClientRect();
    setMenu({ x: client.x - (rect?.left ?? 0), y: client.y - (rect?.top ?? 0), ids: menuIds });
  };

  return {
    menu,
    open: (event, ids) => {
      event.evt.preventDefault();
      event.cancelBubble = true;
      openAt({ x: event.evt.clientX, y: event.evt.clientY }, ids);
    },
    close: () => setMenu(null),
    /**
     * iPadOS Safari never fires `contextmenu` for a touch or pencil long-press,
     * so the canvas implements its own: hold still for half a second to get the
     * same menus a right-click gives — the selection menu on an annotation, the
     * data-feature menu on the map beneath.
     */
    beginLongPress: (event, ids) => {
      if (!isDirectPointer(event)) return;
      cancelLongPress();
      const { clientX: x, clientY: y } = event;
      const timer = window.setTimeout(() => {
        longPressRef.current = null;
        suppressNextClickRef.current = true;
        if (ids && ids.length > 0) {
          openAt({ x, y }, ids);
          return;
        }
        const { map } = useMapInstance.getState();
        if (map && openFeatureMenuAtPoint(map, stagePointFromClient(x, y), { x, y })) return;
        if (useDocumentStore.getState().selectedAnnotationIds.length > 0) openAt({ x, y });
      }, LONG_PRESS_MS);
      longPressRef.current = { timer, x, y };
    },
    trackLongPress: ({ x, y }) => {
      const pending = longPressRef.current;
      if (pending && Math.hypot(x - pending.x, y - pending.y) > LONG_PRESS_SLOP_PX) cancelLongPress();
    },
    cancelLongPress,
    consumeSuppressedClick: () => {
      const suppressed = suppressNextClickRef.current;
      suppressNextClickRef.current = false;
      return suppressed;
    },
    allowClicks: () => {
      suppressNextClickRef.current = false;
    },
  };
}
