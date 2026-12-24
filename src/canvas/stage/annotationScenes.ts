import type { Annotation } from '@/project/cartoproj';
import { annotationOrigin, buildAnnotation, followsMap, type AnnotationContext, type AnnotationScene } from '@/render/annotations';
import { boundsOf, type Bounds } from './geometry';

const settled = new WeakMap<Annotation, AnnotationScene>();

/**
 * An annotation's scene in the editor. The document never changes an annotation
 * in place, so a scene is good for as long as its annotation, unless it shows
 * something about the map or is waiting for text or a picture.
 */
export function editorScene(annotation: Annotation, context: Omit<AnnotationContext, 'target'>): AnnotationScene {
  if (context.editingText || context.imagePending || followsMap(annotation.kind)) {
    return buildAnnotation(annotation, { ...context, target: 'editor' });
  }
  let scene = settled.get(annotation);
  if (!scene) settled.set(annotation, (scene = buildAnnotation(annotation, { ...context, target: 'editor' })));
  return scene;
}

/** The box an annotation takes up on the canvas, leaving its rotation aside. */
export function annotationBounds(annotation: Annotation, context: Omit<AnnotationContext, 'target'>): Bounds {
  return boundsOf(editorScene(annotation, context).bounds, annotationOrigin(annotation, context.projection));
}
