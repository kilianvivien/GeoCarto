import { useEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import { Transformer } from 'react-konva';
import type { Annotation } from '@/project/cartoproj';
import { isLineLike } from './geometry';

const LINE_ANCHORS = ['middle-left', 'middle-right'];
const BOX_ANCHORS = [
  'top-left',
  'top-center',
  'top-right',
  'middle-left',
  'middle-right',
  'bottom-left',
  'bottom-center',
  'bottom-right',
];

interface SelectionHandlesProps {
  annotations: Annotation[];
  selectedIds: string[];
  /** The one the inspector shows; its kind decides which handles there are. */
  primary: Annotation | undefined;
  nodes: React.RefObject<Map<string, Konva.Group>>;
}

/** Handles to resize and turn the selected annotations. Locked ones have none. */
export function SelectionHandles({ annotations, selectedIds, primary, nodes }: SelectionHandlesProps) {
  const ref = useRef<Konva.Transformer>(null);
  const [coarsePointer] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia('(any-pointer: coarse)').matches,
  );

  useEffect(() => {
    const transformer = ref.current;
    if (!transformer) return;
    transformer.nodes(
      selectedIds.flatMap((id) => {
        const annotation = annotations.find((item) => item.id === id);
        const node = nodes.current.get(id);
        return node && annotation?.visible && !annotation.locked ? [node] : [];
      }),
    );
    transformer.getLayer()?.batchDraw();
  }, [annotations, selectedIds, nodes]);

  return (
    <Transformer
      ref={ref}
      rotateEnabled
      // Fingers need bigger targets than a mouse cursor (Apple HIG ~44pt;
      // the anchor hit region is the drawn square, so 2x the mouse size).
      anchorSize={coarsePointer ? 18 : 10}
      enabledAnchors={isLineLike(primary) ? LINE_ANCHORS : BOX_ANCHORS}
      borderStroke="#007aff"
      anchorStroke="#007aff"
      anchorFill="#ffffff"
      ignoreStroke
      boundBoxFunc={(oldBox, newBox) => {
        const sides = [Math.abs(newBox.width), Math.abs(newBox.height)];
        const smallest = isLineLike(primary) ? Math.max(...sides) : Math.min(...sides);
        return smallest < 4 ? oldBox : newBox;
      }}
    />
  );
}
