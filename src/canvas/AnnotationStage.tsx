import { useCallback, useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { Layer, Stage } from 'react-konva';
import { featureFillKey } from '@/layers/geojsonFeatureStyle';
import type { Annotation } from '@/project/cartoproj';
import { useDocumentStore } from '@/state/documentStore';
import { useEditStore } from '@/state/editStore';
import { toolToAnnotationKind, useToolStore } from '@/state/toolStore';
import { useUiStore } from '@/ui/uiStore';
import { useMapInstance } from './mapInstance';
import { openFeatureMenuAtPoint } from './openFeatureMenu';
import { AnnotationNode } from './stage/AnnotationNode';
import { CommentPopover } from './stage/CommentPopover';
import { useEditorView } from './stage/editorView';
import type { Point } from './stage/geometry';
import { isDirectPointer, isStageTarget, isTypingTarget } from './stage/pointer';
import { SelectionHandles } from './stage/SelectionHandles';
import { SelectionMenu } from './stage/SelectionMenu';
import { BrushPreview, Grid, MarqueeBox, ShapeDraftPreview, SmartGuides } from './stage/StageAids';
import { TextEditor } from './stage/TextEditor';
import { useAnnotationDrag } from './stage/useAnnotationDrag';
import { useBrush } from './stage/useBrush';
import { useDrawing } from './stage/useDrawing';
import { useMarquee } from './stage/useMarquee';
import { useSelectionMenu } from './stage/useSelectionMenu';
import { hasEditableText, useTextEditing } from './stage/useTextEditing';
import { layerIdFromRenderId, layerRenderIds } from './syncLayers';
import { CANVAS_GESTURE_START_EVENT } from './touchGestures';

function useStageSize(containerRef: React.RefObject<HTMLDivElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 });

  useEffect(() => {
    const node = containerRef.current;
    if (!node) return;
    const resize = () => setSize({ width: node.clientWidth, height: node.clientHeight });
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    return () => observer.disconnect();
  }, [containerRef]);

  return size;
}

/** Select the data feature the map shows at a point, or nothing. */
function selectGeoJsonFeatureAt(point: Point) {
  const { map } = useMapInstance.getState();
  const { project, selectFeature } = useDocumentStore.getState();
  const ids = map
    ? project.layers.flatMap((layer) => Object.values(layerRenderIds(layer.id))).filter((id) => map.getLayer(id))
    : [];
  const hit = map && ids.length ? map.queryRenderedFeatures([point.x, point.y], { layers: ids })[0] : undefined;
  if (!hit) {
    selectFeature(null);
    return;
  }
  const properties = hit.properties ?? {};
  selectFeature({ layerId: layerIdFromRenderId(hit.layer.id), properties, fillKey: featureFillKey(properties) });
}

/**
 * The annotation layer over the map. It shows the document's annotations and
 * writes edits back to the document store. This component wires pointer and
 * keyboard input to the parts in `stage/`, one per role; how an annotation
 * looks is decided in `src/render`.
 */
export function AnnotationStage() {
  const containerRef = useRef<HTMLDivElement>(null);
  const nodeRefs = useRef(new Map<string, Konva.Group>());
  // Pencils on the glass: while there is one, resting fingers and palms must not paint.
  const activePensRef = useRef(new Set<number>());
  const size = useStageSize(containerRef);
  const view = useEditorView(size);

  const annotations = useDocumentStore((s) => s.project.annotations);
  const annotationGroups = useDocumentStore((s) => s.project.annotationGroups);
  const selectedAnnotationId = useDocumentStore((s) => s.selectedAnnotationId);
  const selectedAnnotationIds = useDocumentStore((s) => s.selectedAnnotationIds);
  const mode = useDocumentStore((s) => s.project.mode);
  const editingVectors = useEditStore((s) => s.editingLayerId !== null);
  const samplingFill = useUiStore((s) => Boolean(s.pendingLegendFillSample || s.pendingAnnotationFillSample));
  const activeTool = useToolStore((s) => s.activeTool);
  const defaultStyle = useToolStore((s) => s.defaultStyle);
  const gridSnapEnabled = useToolStore((s) => s.gridSnapEnabled);
  const gridSpacing = useToolStore((s) => s.gridSpacing);
  const [commentId, setCommentId] = useState<string | null>(null);

  const stagePointFromClient = useCallback(
    (clientX: number, clientY: number) => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
      return {
        x: ((clientX - rect.left) * size.width) / rect.width,
        y: ((clientY - rect.top) * size.height) / rect.height,
      };
    },
    [size.height, size.width],
  );

  const drag = useAnnotationDrag(view);
  const menu = useSelectionMenu(containerRef, stagePointFromClient);
  const text = useTextEditing();
  const drawing = useDrawing(view, setCommentId);
  const brush = useBrush(view, stagePointFromClient);
  const marquee = useMarquee(view, stagePointFromClient);

  // While the vector editor owns the map, the annotation overlay must let pointer
  // events fall through to terra-draw beneath it — otherwise no shape can be
  // clicked, selected, or dragged.
  const capturesPointer =
    mode === 'editing' &&
    !editingVectors &&
    (activeTool === 'move' || activeTool === 'marquee' || activeTool === 'ruler' || toolToAnnotationKind(activeTool) !== null);
  const selectedAnnotation = annotations.find((annotation) => annotation.id === selectedAnnotationId);

  // Enter starts typing in the selected text or pin.
  const { draft: textDraft, start: startTextEditing } = text;
  const canStartTyping = !textDraft && !drawing.draft;
  useEffect(() => {
    if (!canStartTyping || !hasEditableText(selectedAnnotation)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || isTypingTarget(event.target)) return;
      event.preventDefault();
      startTextEditing(selectedAnnotation);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canStartTyping, selectedAnnotation, startTextEditing]);

  // A two-finger navigation gesture claims the fingers: whatever a single
  // finger had started (brush stroke, marquee, drag, pending long-press) is
  // cancelled because its remaining pointer events are swallowed by MapCanvas.
  const cancelGestures = () => {
    menu.cancelLongPress();
    brush.cancel();
    marquee.cancel();
  };
  const cancelGesturesRef = useRef(cancelGestures);
  useEffect(() => {
    cancelGesturesRef.current = cancelGestures;
  });
  useEffect(() => {
    const nodes = nodeRefs.current;
    const onGestureStart = () => {
      cancelGesturesRef.current();
      for (const node of nodes.values()) {
        if (node.isDragging()) node.stopDrag();
      }
    };
    window.addEventListener(CANVAS_GESTURE_START_EVENT, onGestureStart);
    return () => window.removeEventListener(CANVAS_GESTURE_START_EVENT, onGestureStart);
  }, []);

  const idsForAnnotation = (annotation: Annotation) =>
    annotationGroups.find((group) => group.id === annotation.groupId)?.annotationIds ?? [annotation.id];

  const nodeRef = useCallback((id: string, node: Konva.Group | null) => {
    if (node) nodeRefs.current.set(id, node);
    else nodeRefs.current.delete(id);
  }, []);

  /** A press (mouse) or tap (touch, pen) on the empty canvas. */
  const pressCanvas = (event: KonvaEventObject<MouseEvent>) => {
    if (mode !== 'editing' || !isStageTarget(event)) return;
    const pointer = event.target.getStage()?.getPointerPosition();
    if (!pointer) return;
    if (activeTool !== 'move') {
      drawing.place(pointer);
      return;
    }
    text.commit();
    if (samplingFill) useUiStore.getState().cancelFillSample();
    useDocumentStore.getState().selectAnnotation(null);
    selectGeoJsonFeatureAt(pointer);
  };

  return (
    <div
      ref={containerRef}
      data-testid="annotation-stage"
      className="absolute inset-0 z-20"
      style={{
        pointerEvents: capturesPointer ? 'auto' : 'none',
        cursor: samplingFill ? 'crosshair' : undefined,
      }}
      onPointerDown={(event) => {
        if (event.pointerType === 'pen') activePensRef.current.add(event.pointerId);
        if (event.button !== 0) return;
        if (activeTool === 'paint') {
          if (event.pointerType === 'touch' && activePensRef.current.size > 0) return;
          brush.press(event);
        } else if (activeTool === 'marquee') marquee.press(event);
      }}
      onPointerMove={(event) => {
        menu.trackLongPress({ x: event.clientX, y: event.clientY });
        if (!brush.move(event)) marquee.move(event);
      }}
      onPointerUp={(event) => {
        activePensRef.current.delete(event.pointerId);
        menu.cancelLongPress();
        // Konva's click handlers (which consume the long-press suppression
        // flag) run on the content canvas before the event bubbles up here —
        // anything still set is stale and must not eat a future tap.
        window.setTimeout(menu.allowClicks, 0);
        if (!brush.lift(event)) marquee.lift(event);
      }}
      onPointerCancel={(event) => {
        activePensRef.current.delete(event.pointerId);
        menu.allowClicks();
        cancelGestures();
      }}
    >
      <Stage
        width={size.width}
        height={size.height}
        listening={capturesPointer}
        // One pipeline for mouse, touch, and pen. A mouse acts on press, as
        // before; touch and pencil act on tap (pointerclick) so a landing
        // finger that turns into a two-finger navigation gesture never places
        // an annotation — the gesture swallows its pointerup, and no tap fires.
        onPointerDown={(event) => {
          if (!isDirectPointer(event.evt)) pressCanvas(event);
          else if (isStageTarget(event)) menu.beginLongPress(event.evt);
        }}
        onPointerClick={(event) => {
          if (!isDirectPointer(event.evt) || menu.consumeSuppressedClick()) return;
          pressCanvas(event);
        }}
        onPointerMove={(event) => {
          const pointer = event.target.getStage()?.getPointerPosition();
          if (pointer) drawing.preview(pointer);
        }}
        onPointerDblClick={() => drawing.finish()}
        onContextMenu={(event) => {
          if (mode !== 'editing') return;
          // Right-click on empty canvas space (annotations stop propagation in
          // their own handler): offer to edit a data-layer feature under the
          // cursor. In editing mode this overlay captures the event, so MapLibre
          // never sees it — we forward the hit-test here instead.
          const stage = event.target.getStage();
          const pointer = stage?.getPointerPosition();
          const { map } = useMapInstance.getState();
          const client = { x: event.evt.clientX, y: event.evt.clientY };
          if (event.target === stage && map && pointer && openFeatureMenuAtPoint(map, pointer, client)) {
            event.evt.preventDefault();
            return;
          }
          if (selectedAnnotationIds.length > 0) menu.open(event);
          else event.evt.preventDefault();
        }}
      >
        <Layer>
          {gridSnapEnabled && <Grid size={size} spacing={gridSpacing} />}
          {annotations.map((annotation) =>
            annotation.visible ? (
              <AnnotationNode
                key={annotation.id}
                annotation={annotation}
                view={view}
                nodeRef={nodeRef}
                draggable={mode === 'editing' && !annotation.locked && activeTool === 'move'}
                selected={selectedAnnotationIds.includes(annotation.id)}
                editingText={textDraft?.id === annotation.id}
                drag={drag}
                menu={menu}
                idsForAnnotation={idsForAnnotation}
                onEditText={startTextEditing}
                onEditComment={setCommentId}
              />
            ) : null,
          )}
          {drawing.draft && <ShapeDraftPreview draft={drawing.draft} style={defaultStyle} />}
          {brush.draft && <BrushPreview draft={brush.draft} style={defaultStyle} />}
          <MarqueeBox box={marquee.box} />
          <SmartGuides guides={drag.guides} size={size} />
          <SelectionHandles
            annotations={annotations}
            selectedIds={selectedAnnotationIds}
            primary={selectedAnnotation}
            nodes={nodeRefs}
          />
        </Layer>
      </Stage>
      <TextEditor editing={text} projection={view.projection} />
      {commentId && <CommentPopover editorId={commentId} onClose={() => setCommentId(null)} />}
      {menu.menu && <SelectionMenu menu={menu.menu} onClose={menu.close} />}
    </div>
  );
}
