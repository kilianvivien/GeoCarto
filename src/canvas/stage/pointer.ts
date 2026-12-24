import Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import type { Annotation } from '@/project/cartoproj';

/**
 * True for touch and pen contacts. The annotation tools act on *tap* for these
 * (a finger that lands may still become a two-finger navigation gesture, and
 * Apple Pencil should behave the same way), while a mouse keeps acting on
 * press exactly as before. `undefined` covers browsers/tests without
 * PointerEvent.pointerType.
 */
export function isDirectPointer(evt: MouseEvent | PointerEvent): boolean {
  const pointerType = (evt as PointerEvent).pointerType;
  return pointerType === 'touch' || pointerType === 'pen';
}

/** Delay before a touch/pen press opens the context menu (iPadOS long-press). */
export const LONG_PRESS_MS = 500;
/** Finger travel that cancels a pending long-press. */
export const LONG_PRESS_SLOP_PX = 8;

/** Annotation ids under a pointer, topmost first, for Alt-click overlap cycling. */
export function annotationIdsAtPointer(event: KonvaEventObject<MouseEvent>, annotations: Annotation[]): string[] {
  const stage = event.target.getStage();
  const pointer = stage?.getPointerPosition();
  if (!stage || !pointer) return [];
  const annotationIds = new Set(annotations.map((annotation) => annotation.id));
  const hits: string[] = [];
  for (const shape of stage.getAllIntersections(pointer).reverse()) {
    let node: Konva.Node | null = shape;
    while (node && !annotationIds.has(node.id())) node = node.getParent();
    const id = node?.id();
    if (id && !hits.includes(id)) hits.push(id);
  }
  return hits;
}

export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target.isContentEditable;
}

export function blurFocusedControl() {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
}

export function isStageTarget(event: KonvaEventObject<MouseEvent>) {
  return event.target === event.target.getStage() || event.target instanceof Konva.Layer;
}
