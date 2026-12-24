import type { BasemapConfig, CartoProject, GeoJsonLayer } from './cartoproj';
import { sha256 } from './contentHash';
import type { AnnotationV2, AssetRef, BasemapV2, CartoProjectV2, DataSource, LayerV2, Page } from './v2';

/**
 * Turn a v1 document into the equivalent v2 one. Pure: the input is left alone
 * (large data is shared with the result, not copied) and the same input always
 * gives the same output.
 *
 * Expects a complete v1 document, as `deserializeProject` returns it. Files
 * from older releases go through its defaults first.
 */
export function migrateV1toV2(project: CartoProject): CartoProjectV2 {
  const { mode, meta, viewport, exportFrame, basemap, lockedMapView, engine, projection, layers, annotations, annotationGroups } = project;

  const assets = new Map<string, AssetRef>();
  const assetFor = (dataUrl: string, kind: AssetRef['kind'], mimeType?: string): string => {
    const id = `sha256-${sha256(dataUrl)}`;
    if (!assets.has(id)) {
      const declared = /^data:([^;,]+)/.exec(dataUrl)?.[1];
      assets.set(id, { id, kind, mimeType: mimeType ?? declared ?? 'application/octet-stream', dataUrl });
    }
    return id;
  };
  const migrateBasemap = (config: BasemapConfig): BasemapV2 => {
    if (config.kind !== 'static') return config;
    const { dataUrl, ...rest } = config;
    return { ...rest, assetId: assetFor(dataUrl, config.mediaType === 'pdf' ? 'document' : 'image', config.mimeType) };
  };

  // Only truly identical data is merged. Importing one file twice gives its
  // features different ids, which styles refer to, so those stay apart.
  const sources: DataSource[] = [];
  const sourceByContent = new Map<string, DataSource>();
  const usedIds = new Set<string>();
  const sourceFor = (layer: GeoJsonLayer): DataSource => {
    const content = JSON.stringify(layer.data);
    // Same data under another declared geometry or count is kept apart, so
    // that nothing a layer said about itself gets lost.
    const key = `${layer.geometry}:${layer.featureCount}:${sha256(content)}`;
    const known = sourceByContent.get(key);
    if (known) return known;
    const base = `source-${layer.id}`;
    let id = base;
    for (let n = 2; usedIds.has(id); n += 1) id = `${base}-${n}`;
    usedIds.add(id);
    const { name, geometry, featureCount, data } = layer;
    const source: DataSource = { id, kind: 'geojson', name, geometry, featureCount, data };
    sourceByContent.set(key, source);
    sources.push(source);
    return source;
  };
  const migratedLayers = layers.map((layer): LayerV2 => {
    const migrated: Partial<GeoJsonLayer> & { sourceId: string } = { ...layer, sourceId: sourceFor(layer).id };
    delete migrated.data;
    delete migrated.geometry;
    delete migrated.featureCount;
    return migrated as LayerV2;
  });

  const page: Page = {
    id: 'page-1',
    name: '',
    mode,
    frame: exportFrame,
    camera: viewport,
    basemap: migrateBasemap(basemap),
    engine,
    projection,
    lockedMapView: lockedMapView && { ...lockedMapView, basemap: migrateBasemap(lockedMapView.basemap) },
    annotations: annotations.map((annotation): AnnotationV2 => {
      if (annotation.kind !== 'image') return annotation;
      const { src, ...rest } = annotation;
      return { ...rest, assetId: src ? assetFor(src, 'image') : null };
    }),
    annotationGroups,
    layerOverrides: {},
  };

  return {
    version: 2,
    meta,
    sources,
    assets: [...assets.values()],
    theme: { colors: {}, fonts: {} },
    layers: migratedLayers,
    pages: [page],
  };
}

/** What a v1 file cannot hold, for the "Export a 0.4 copy" list. */
export type V1Loss = 'pages' | 'theme';

/**
 * The reverse, for copies that 0.4 can open. `lost` names what the copy leaves
 * out, and is empty when it is complete. Pages after the first are dropped, and
 * a page's layer visibility is written into the layers themselves.
 */
export function downgradeV2toV1(project: CartoProjectV2): { project: CartoProject; lost: V1Loss[] } {
  const [page] = project.pages;
  if (!page) throw new Error('A v2 project needs at least one page');
  const contentOf = (assetId: string | null): string => {
    if (assetId === null) return '';
    const asset = project.assets.find((candidate) => candidate.id === assetId);
    if (!asset) throw new Error(`Missing asset ${assetId}`);
    return asset.dataUrl;
  };
  const restoreBasemap = (config: BasemapV2): BasemapConfig => {
    if (config.kind !== 'static') return config;
    const { assetId, ...rest } = config;
    return { ...rest, dataUrl: contentOf(assetId) };
  };

  const lost: V1Loss[] = [];
  if (project.pages.length > 1) lost.push('pages');
  if (Object.keys(project.theme.colors).length > 0 || Object.keys(project.theme.fonts).length > 0) lost.push('theme');

  return {
    lost,
    project: {
      version: 1,
      mode: page.mode,
      meta: project.meta,
      viewport: page.camera,
      exportFrame: page.frame,
      basemap: restoreBasemap(page.basemap),
      lockedMapView: page.lockedMapView && { ...page.lockedMapView, basemap: restoreBasemap(page.lockedMapView.basemap) },
      engine: page.engine,
      projection: page.projection,
      layers: project.layers.map(({ sourceId, ...layer }): GeoJsonLayer => {
        const source = project.sources.find((candidate) => candidate.id === sourceId);
        if (!source) throw new Error(`Missing source ${sourceId}`);
        const { geometry, featureCount, data } = source;
        return { ...layer, visible: page.layerOverrides[layer.id]?.visible ?? layer.visible, geometry, featureCount, data };
      }),
      annotations: page.annotations.map((annotation) => {
        if (annotation.kind !== 'image') return annotation;
        const { assetId, ...rest } = annotation;
        return { ...rest, src: contentOf(assetId) };
      }),
      annotationGroups: page.annotationGroups,
    },
  };
}
