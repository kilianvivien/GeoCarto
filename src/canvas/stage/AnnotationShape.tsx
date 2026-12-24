import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type Konva from 'konva';
import type { Context } from 'konva/lib/Context';
import { Shape } from 'react-konva';
import type { Annotation } from '@/project/cartoproj';
import { followsMap, placeAnnotation, type AnnotationContext } from '@/render/annotations';
import { drawNode, fillGeometry, strokeGeometry } from '@/render/canvasBackend';
import { holdImage } from '@/render/images';
import { editorScene } from './annotationScenes';

/** Konva wraps the canvas context; the scene painter needs the real one. */
function nativeContext(context: Context): CanvasRenderingContext2D {
  return context._context;
}

/** Whether a picture still has to be decoded. Holds it for as long as it is shown. */
function useImagePending(src: string | null): boolean {
  const [ready, setReady] = useState<string | null>(null);
  useEffect(() => {
    if (!src) return;
    let current = true;
    const held = holdImage(src);
    void held.ready.then((loaded) => {
      if (current && loaded) setReady(src);
    });
    return () => {
      current = false;
      held.release();
    };
  }, [src]);
  return src !== null && ready !== src;
}

interface AnnotationShapeProps {
  annotation: Annotation;
  editingText: boolean;
  /** What the map shows now; only read by the kinds that follow it. */
  view: Pick<AnnotationContext, 'projection' | 'metersPerPixel' | 'bearing'>;
}

/**
 * One annotation, painted by the renderer the exports use. Konva only keeps
 * its place on the stage, its hit area, and the box its handles hold on to.
 */
export const AnnotationShape = memo(
  function AnnotationShape({ annotation, editingText, view }: AnnotationShapeProps) {
    const shapeRef = useRef<Konva.Shape>(null);
    const imagePending = useImagePending(annotation.kind === 'image' && annotation.src ? annotation.src : null);
    const scene = editorScene(annotation, { ...view, editingText, imagePending });

    useLayoutEffect(() => {
      const shape = shapeRef.current;
      if (shape) shape.getSelfRect = () => scene.grip;
    }, [scene]);

    return (
      <Shape
        ref={shapeRef}
        listening={scene.hit.length > 0}
        sceneFunc={(context) => {
          // The Konva group around it already moves and turns the shape.
          drawNode(nativeContext(context), { ...placeAnnotation(annotation, scene.nodes, { x: 0, y: 0 }), rotation: 0 });
        }}
        hitFunc={(context, shape) => {
          const hit = nativeContext(context);
          hit.save();
          hit.fillStyle = shape.colorKey;
          hit.strokeStyle = shape.colorKey;
          for (const area of scene.hit) {
            if (area.filled) fillGeometry(hit, area.geometry);
            if (area.strokeWidth > 0) {
              hit.lineWidth = area.strokeWidth;
              strokeGeometry(hit, area.geometry);
            }
          }
          hit.restore();
        }}
      />
    );
  },
  (before, after) =>
    before.annotation === after.annotation &&
    before.editingText === after.editingText &&
    (before.view === after.view || !followsMap(after.annotation.kind)),
);
