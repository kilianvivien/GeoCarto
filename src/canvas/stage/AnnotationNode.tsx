import type Konva from 'konva';
import type { KonvaEventObject } from 'konva/lib/Node';
import { Group, Rect } from 'react-konva';
import type { Annotation, LegendSymbol } from '@/project/cartoproj';
import { annotationOrigin } from '@/render/annotations';
import { useDocumentStore } from '@/state/documentStore';
import { legendFillFromStyle, legendSymbolFromAnnotation } from '@/style/legendSwatches';
import { applyAnnotationTransform } from '@/tools/annotationTransforms';
import { useUiStore } from '@/ui/uiStore';
import { AnnotationShape } from './AnnotationShape';
import type { EditorView } from './editorView';
import { pointerGeo } from './geometry';
import { annotationIdsAtPointer, blurFocusedControl, isDirectPointer } from './pointer';
import type { AnnotationDrag } from './useAnnotationDrag';
import type { SelectionMenuControls } from './useSelectionMenu';

function isFillSampleSource(annotation: Annotation) {
  return annotation.kind === 'rectangle' || annotation.kind === 'ellipse' || annotation.kind === 'polygon';
}

function legendEntryPatchForSample(symbol: LegendSymbol) {
  if (symbol.kind !== 'fill') return { symbol };
  const fillStyle = {
    fillColor: symbol.fillColor,
    fillPattern: symbol.fillPattern,
    hatchColor: symbol.hatchColor,
    hatchSpacing: symbol.hatchSpacing,
  };
  return {
    symbol,
    swatchColor: symbol.fillColor,
    fillStyle,
  };
}

/**
 * Hand the clicked annotation to whichever style picker is waiting for one.
 * Returns false when none is, and the click is an ordinary selection.
 */
function takeFillSample(annotation: Annotation): boolean {
  const { pendingLegendFillSample, pendingAnnotationFillSample } = useUiStore.getState();
  const { project, setSelectedAnnotations, updateAnnotation, updateAnnotationStyle } = useDocumentStore.getState();
  if (pendingLegendFillSample) {
    const sampled = legendSymbolFromAnnotation(annotation);
    const legend = project.annotations.find((item) => item.id === pendingLegendFillSample.legendId);
    if (sampled && legend?.kind === 'legend') {
      updateAnnotation(legend.id, {
        entries: legend.entries.map((entry, index) =>
          index === pendingLegendFillSample.entryIndex ? { ...entry, ...legendEntryPatchForSample(sampled) } : entry,
        ),
      } as Partial<Annotation>);
      setSelectedAnnotations([legend.id]);
    }
    useUiStore.getState().cancelLegendFillSample();
    return true;
  }
  if (
    pendingAnnotationFillSample &&
    isFillSampleSource(annotation) &&
    annotation.id !== pendingAnnotationFillSample.annotationId
  ) {
    updateAnnotationStyle(pendingAnnotationFillSample.annotationId, legendFillFromStyle(annotation.style));
    useUiStore.getState().cancelAnnotationFillSample();
    setSelectedAnnotations([pendingAnnotationFillSample.annotationId]);
    return true;
  }
  return false;
}

function select(event: KonvaEventObject<MouseEvent>, annotation: Annotation, idsForAnnotation: (annotation: Annotation) => string[]) {
  const { project, selectedAnnotationId, selectAnnotation, setSelectedAnnotations, toggleAnnotationSelection } =
    useDocumentStore.getState();
  if (event.evt.altKey) {
    // Alt-click walks down through whatever overlaps here.
    const hits = annotationIdsAtPointer(event, project.annotations);
    if (hits.length > 0) selectAnnotation(hits[(hits.indexOf(selectedAnnotationId ?? '') + 1) % hits.length]);
    return;
  }
  if (event.evt.metaKey || event.evt.ctrlKey || event.evt.shiftKey) toggleAnnotationSelection(annotation.id);
  else setSelectedAnnotations(idsForAnnotation(annotation));
}

interface AnnotationNodeProps {
  annotation: Annotation;
  view: EditorView;
  nodeRef: (id: string, node: Konva.Group | null) => void;
  draggable: boolean;
  selected: boolean;
  editingText: boolean;
  drag: AnnotationDrag;
  menu: SelectionMenuControls;
  idsForAnnotation: (annotation: Annotation) => string[];
  onEditText: (annotation: Annotation) => void;
  onEditComment: (id: string) => void;
}

/** An annotation on the stage: its drawing, and everything a pointer can do to it. */
export function AnnotationNode({
  annotation,
  view,
  nodeRef,
  draggable,
  selected,
  editingText,
  drag,
  menu,
  idsForAnnotation,
  onEditText,
  onEditComment,
}: AnnotationNodeProps) {
  const position = annotationOrigin(annotation, view.projection);
  const hasEditableText = annotation.kind === 'text' || annotation.kind === 'pin';
  return (
    <Group
      ref={(node) => nodeRef(annotation.id, node)}
      id={annotation.id}
      x={position.x}
      y={position.y}
      rotation={annotation.rotation}
      draggable={draggable}
      onPointerDown={(event) => {
        if (event.evt.button === 2) {
          event.cancelBubble = true;
          return;
        }
        // Touch/pencil: holding an annotation opens its context menu.
        if (isDirectPointer(event.evt)) menu.beginLongPress(event.evt, idsForAnnotation(annotation));
        blurFocusedControl();
        if (event.evt.detail >= 2 && hasEditableText) {
          event.cancelBubble = true;
          onEditText(annotation);
        }
      }}
      onContextMenu={(event) => menu.open(event, idsForAnnotation(annotation))}
      onPointerClick={(event) => {
        event.cancelBubble = true;
        if (menu.consumeSuppressedClick()) return;
        if (takeFillSample(annotation)) return;
        blurFocusedControl();
        select(event, annotation, idsForAnnotation);
      }}
      onPointerDblClick={(event) => {
        event.cancelBubble = true;
        if (hasEditableText) onEditText(annotation);
        else if (annotation.kind === 'comment') onEditComment(annotation.id);
      }}
      onDragStart={() => drag.start(annotation, idsForAnnotation(annotation))}
      onDragMove={(event) => drag.move(annotation, event)}
      onDragEnd={(event) => drag.end(annotation, event)}
      onTransformEnd={(event) => {
        const node = event.target;
        const patch = applyAnnotationTransform(annotation, {
          position: { x: node.x(), y: node.y() },
          rotation: node.rotation(),
          scaleX: node.scaleX(),
          scaleY: node.scaleY(),
        });
        if (annotation.anchorMode === 'map') {
          patch.geoAnchor = pointerGeo(view.projection, { x: node.x(), y: node.y() });
        }
        node.scale({ x: 1, y: 1 });
        useDocumentStore.getState().updateAnnotation(annotation.id, patch);
      }}
    >
      <AnnotationShape annotation={annotation} editingText={editingText} view={view} />
      {selected && annotation.locked && (
        <Rect x={-8} y={-8} width={16} height={16} stroke="#ff9500" dash={[4, 4]} listening={false} />
      )}
    </Group>
  );
}
