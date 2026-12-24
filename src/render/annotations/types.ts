import type { Annotation } from '@/project/cartoproj';
import type { CanvasProjection } from '@/canvas/canvasProjection';
import type { Geometry } from '../geometry';
import type { SceneNode } from '../scene';

/** What drawing an annotation can depend on besides the annotation itself. */
export interface AnnotationContext {
  /** Review comments and image placeholders exist in the editor only. */
  target: 'editor' | 'export';
  projection: CanvasProjection | null;
  /** Ground distance of a pixel at the center of the map, `null` without a map. */
  metersPerPixel: number | null;
  bearing: number;
  /** Its text is being typed over in the editor. */
  editingText?: boolean;
  /** Its picture has not been decoded. */
  imagePending?: boolean;
}

export interface AnnotationDrawing {
  /** Placed relative to the annotation's position, before its rotation. */
  nodes: SceneNode[];
  /**
   * Where a pointer grabs the annotation, when that is not simply what is drawn.
   * An empty list lets every click through.
   */
  hit?: Geometry[];
}

export type AnnotationBuilder<A extends Annotation> = (annotation: A, context: AnnotationContext) => AnnotationDrawing;
/** The annotation type that covers a kind. Lines and arrows share one. */
export type AnnotationOf<K extends Annotation['kind']> = { [T in Annotation['kind']]: Annotation & { kind: T } }[K];
