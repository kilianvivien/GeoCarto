import type { FeatureCollection } from 'geojson';
import type { Viewport } from '@/state/viewportStore';
import type {
  Annotation,
  AnnotationGroup,
  BasemapConfig,
  ExportFrame,
  GeoJsonLayer,
  GeometryKind,
  ImageAnnotation,
  LockedMapView,
  MapEngine,
  ProjectMode,
  ProjectionConfig,
} from './cartoproj';

/**
 * Project format v2 (0.5.0). Types and migration only: the app still reads,
 * edits, and saves v1, and `schema.ts` still refuses `version: 2` files, until
 * the store and the serializer move over (M38).
 *
 * What changes from v1:
 * - Data is stored once in `sources`; layers point to it.
 * - Images are stored once in `assets`, named after their content.
 * - Everything that describes one composition moves into a page.
 */
export interface CartoProjectV2 {
  version: 2;
  meta: { name: string; createdAt: string; updatedAt: string };
  sources: DataSource[];
  assets: AssetRef[];
  theme: ProjectTheme;
  /** Ordered bottom → top, shared by every page. */
  layers: LayerV2[];
  /** Never empty. One page until multi-page projects (M44) ship. */
  pages: Page[];
}

/**
 * A dataset. Several layers may draw it, so editing features through one layer
 * must first give that layer its own copy when another layer uses the source.
 */
export interface DataSource {
  id: string;
  kind: 'geojson';
  name: string;
  geometry: GeometryKind;
  featureCount: number;
  data: FeatureCollection;
}

/** An embedded file. Its id is derived from its content, so equal files are stored once. */
export interface AssetRef {
  /** `sha256-` + hex digest of `dataUrl`. */
  id: string;
  kind: 'image' | 'document';
  mimeType: string;
  /** The content, in the plain-JSON encoding. The zipped package stores the bytes as a file. */
  dataUrl: string;
}

/** Named design values (M40). Empty for a project that styles everything directly. */
export interface ProjectTheme {
  colors: Record<string, string>;
  fonts: Record<string, string>;
}

export type LayerV2 = Omit<GeoJsonLayer, 'data' | 'geometry' | 'featureCount'> & { sourceId: string };

export type ImageAnnotationV2 = Omit<ImageAnnotation, 'src'> & {
  /** Null for a placeholder that has no picture yet. */
  assetId: string | null;
};
export type AnnotationV2 = Exclude<Annotation, ImageAnnotation> | ImageAnnotationV2;

type StaticBasemap = Extract<BasemapConfig, { kind: 'static' }>;
export type BasemapV2 =
  | Exclude<BasemapConfig, StaticBasemap>
  | (Omit<StaticBasemap, 'dataUrl'> & { assetId: string });

/** How a page draws a shared layer differently from the layer itself. */
export interface LayerOverride {
  visible?: boolean;
}

/** One composition: a frame, the map in it, and what is drawn on top. */
export interface Page {
  id: string;
  /** Empty until the user names it; the interface then shows its number. */
  name: string;
  mode: ProjectMode;
  frame: ExportFrame;
  camera: Viewport;
  basemap: BasemapV2;
  engine: MapEngine;
  projection: ProjectionConfig | null;
  lockedMapView: (Omit<LockedMapView, 'basemap'> & { basemap: BasemapV2 }) | null;
  annotations: AnnotationV2[];
  annotationGroups: AnnotationGroup[];
  /** Keyed by layer id. */
  layerOverrides: Record<string, LayerOverride>;
}
