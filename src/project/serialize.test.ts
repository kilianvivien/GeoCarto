import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  DEFAULT_ANNOTATION_STYLE,
  DEFAULT_BASEMAP,
  DEFAULT_GEOJSON_STYLE,
  DEFAULT_PROJECTION_CONFIG,
  type Annotation,
  type ChoroplethStyle,
  type GeoJsonLayer,
} from './cartoproj';
import { deserializeProject, ProjectLoadError, serializeProject } from './serialize';

function rectAnnotation(): Annotation {
  return {
    id: 'a1',
    kind: 'rectangle',
    name: 'Rect',
    visible: true,
    locked: false,
    anchorMode: 'canvas',
    position: { x: 10, y: 20 },
    geoAnchor: null,
    rotation: 0,
    opacity: 1,
    style: { ...DEFAULT_ANNOTATION_STYLE },
    width: 100,
    height: 50,
    cornerRadius: 4,
  };
}

function pinAnnotation(): Annotation {
  return {
    id: 'a2',
    kind: 'pin',
    name: 'Pin',
    visible: true,
    locked: false,
    anchorMode: 'map',
    position: { x: 0, y: 0 },
    geoAnchor: [2.35, 48.85],
    rotation: 0,
    opacity: 1,
    style: { ...DEFAULT_ANNOTATION_STYLE },
    label: 'Paris',
    size: 24,
  };
}

function measurementAnnotation(): Annotation {
  return {
    id: 'a3',
    kind: 'measurement',
    name: 'Distance',
    visible: true,
    locked: false,
    anchorMode: 'map',
    position: { x: 100, y: 120 },
    geoAnchor: [2.35, 48.85],
    rotation: 0,
    opacity: 1,
    style: { ...DEFAULT_ANNOTATION_STYLE },
    groupId: 'g1',
    points: [0, 0, 90, 30],
    geoPoints: [
      [2.35, 48.85],
      [2.36, 48.86],
    ],
    unitSystem: 'metric',
  };
}

function geoLayer(): GeoJsonLayer {
  return {
    id: 'l1',
    kind: 'geojson',
    name: 'Roads',
    visible: true,
    locked: false,
    geometry: 'line',
    featureCount: 1,
    data: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: 'Main St' },
          geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] },
        },
      ],
    },
    style: { ...DEFAULT_GEOJSON_STYLE },
    renderStrategy: 'vector',
  };
}

describe('serializeProject / deserializeProject', () => {
  it('round-trips an empty project', () => {
    const original = createEmptyProject('Demo');
    const restored = deserializeProject(serializeProject(original));
    expect(restored).toEqual(original);
  });

  it('round-trips a project with layers and mixed annotations', () => {
    const original = createEmptyProject('Cities');
    original.layers.push(geoLayer());
    original.annotations.push(rectAnnotation(), pinAnnotation(), measurementAnnotation());
    original.annotationGroups.push({
      id: 'g1',
      name: 'Inset labels',
      locked: false,
      annotationIds: ['a1', 'a3'],
    });
    original.mode = 'editing';
    original.lockedMapView = {
      viewport: { center: [2, 48], zoom: 6, bearing: 0, pitch: 0 },
      exportFrame: { ...original.exportFrame },
      basemap: original.basemap,
      lockedAt: '2026-05-25T12:00:00.000Z',
    };
    const restored = deserializeProject(serializeProject(original));
    expect(restored).toEqual(original);
    expect(restored.annotations).toHaveLength(3);
    expect(restored.annotationGroups[0].annotationIds).toEqual(['a1', 'a3']);
    expect(restored.layers[0].data.features).toHaveLength(1);
  });

  it('gives documents saved before 0.5.0 the resolution their page size implies', () => {
    const open = (exportFrame: object) =>
      deserializeProject(JSON.stringify({ ...createEmptyProject('Old'), exportFrame })).exportFrame.ppi;
    expect(open({ width: 1754, height: 1240, preset: 'a4-landscape' })).toBe(150);
    expect(open({ width: 1920, height: 1080, preset: '16-9' })).toBe(96);
    expect(open({ width: 3000, height: 2000, preset: 'custom', ppi: 300 })).toBe(300);
  });

  it('round-trips a pressure brush stroke', () => {
    const original = createEmptyProject('Sketch');
    const base = rectAnnotation();
    original.annotations.push({
      ...base,
      id: 'stroke1',
      kind: 'line',
      lineRole: 'brush',
      points: [0, 0, 12, 4, 30, 8],
      pressures: [0.25, 0.8, 0.4],
    } as (typeof original.annotations)[number]);
    original.mode = 'editing';
    const restored = deserializeProject(serializeProject(original));
    expect(restored).toEqual(original);
    const stroke = restored.annotations[0];
    expect(stroke.kind === 'line' && stroke.pressures).toEqual([0.25, 0.8, 0.4]);
  });

  it('round-trips a layer with a materialized choropleth dataStyle', () => {
    const original = createEmptyProject('Population');
    const choropleth: ChoroplethStyle = {
      kind: 'choropleth',
      attribute: 'population',
      method: 'quantile',
      classCount: 5,
      breaks: [10, 20, 30, 40],
      paletteId: 'blues',
      reverse: false,
      missingColor: '#cccccc',
    };
    original.layers.push({ ...geoLayer(), style: { ...DEFAULT_GEOJSON_STYLE, dataStyle: choropleth } });
    const restored = deserializeProject(serializeProject(original));
    expect(restored).toEqual(original);
    expect(restored.layers[0].style.dataStyle).toEqual(choropleth);
  });

  it('loads an older v1 project file with no dataStyle field at all', () => {
    const original = createEmptyProject('Legacy');
    original.layers.push(geoLayer());
    const restored = deserializeProject(serializeProject(original));
    expect(restored.layers[0].style.dataStyle).toBeUndefined();
  });

  it('rejects malformed JSON', () => {
    expect(() => deserializeProject('not json')).toThrow(ProjectLoadError);
  });

  it('defaults a layer render strategy to vector for older v1 project files', () => {
    const project = createEmptyProject('Legacy');
    const layer = geoLayer() as unknown as { renderStrategy?: unknown };
    delete layer.renderStrategy;
    project.layers = [layer as unknown as (typeof project.layers)[number]];
    const restored = deserializeProject(serializeProject(project));
    expect(restored.layers[0].renderStrategy).toBe('vector');
  });

  it('rejects an unsupported version', () => {
    const project = createEmptyProject() as unknown as { version: number };
    project.version = 2;
    expect(() => deserializeProject(JSON.stringify(project))).toThrow(/version/i);
  });

  it('fills in a missing meta block, so compact authored files open', () => {
    const project = createEmptyProject() as unknown as { meta?: unknown };
    delete project.meta;
    const opened = deserializeProject(JSON.stringify(project));
    expect(opened.meta.name).toBe('Untitled');
    expect(Date.parse(opened.meta.createdAt)).not.toBeNaN();
  });

  it('rejects a malformed meta block', () => {
    const project = createEmptyProject() as unknown as { meta: unknown };
    project.meta = { name: 42 };
    expect(() => deserializeProject(JSON.stringify(project))).toThrow(/meta\.name/);
  });

  it('rejects a non-numeric viewport center', () => {
    const project = createEmptyProject();
    (project.viewport as unknown as { center: unknown[] }).center = ['x', 'y'];
    expect(() => deserializeProject(JSON.stringify(project))).toThrow(/center/i);
  });

  it('defaults optional Phase 1 fields from older v1 project files', () => {
    const project = createEmptyProject('Legacy') as unknown as {
      annotations?: unknown;
      annotationGroups?: unknown;
      basemap?: unknown;
      lockedMapView?: unknown;
    };
    delete project.annotations;
    delete project.annotationGroups;
    delete project.basemap;
    delete project.lockedMapView;

    const restored = deserializeProject(JSON.stringify(project));
    expect(restored.annotations).toEqual([]);
    expect(restored.annotationGroups).toEqual([]);
    expect(restored.basemap).toEqual(DEFAULT_BASEMAP);
    expect(restored.lockedMapView).toBeNull();
  });

  it('defaults basemap sub-layers on built-in basemaps from older v1 project files', () => {
    const project = createEmptyProject('Legacy basemap');
    delete (project.basemap as { sublayers?: unknown }).sublayers;

    const restored = deserializeProject(JSON.stringify(project));
    if (restored.basemap.kind !== 'builtin') throw new Error('expected builtin basemap');
    expect(restored.basemap.sublayers).toEqual({
      earth: true,
      roads: true,
      labels: true,
      places: true,
      pois: true,
      water: true,
      landcover: true,
      landuse: true,
      buildings: true,
      boundaries: true,
    });
  });

  it('preserves partial basemap sub-layer overrides while defaulting missing keys', () => {
    const project = createEmptyProject('Partial sublayers');
    if (project.basemap.kind === 'builtin') {
      (project.basemap as { sublayers: Record<string, unknown> }).sublayers = { labels: false };
    }
    const restored = deserializeProject(JSON.stringify(project));
    if (restored.basemap.kind !== 'builtin') throw new Error('expected builtin basemap');
    expect(restored.basemap.sublayers.labels).toBe(false);
    expect(restored.basemap.sublayers.places).toBe(false);
    expect(restored.basemap.sublayers.pois).toBe(false);
    expect(restored.basemap.sublayers.landcover).toBe(true);
    expect(restored.basemap.sublayers.roads).toBe(true);
  });

  it('defaults newer annotation effect fields from older v1 project files', () => {
    const project = createEmptyProject('Legacy effects');
    const annotation = rectAnnotation();
    delete (annotation.style as Partial<typeof annotation.style>).haloColor;
    delete (annotation.style as Partial<typeof annotation.style>).haloWidth;
    delete (annotation.style as Partial<typeof annotation.style>).shadowColor;
    delete (annotation.style as Partial<typeof annotation.style>).shadowBlur;
    delete (annotation.style as Partial<typeof annotation.style>).shadowOffsetX;
    delete (annotation.style as Partial<typeof annotation.style>).shadowOffsetY;
    delete (annotation.style as Partial<typeof annotation.style>).blendMode;
    project.annotations.push(annotation);

    const restored = deserializeProject(JSON.stringify(project));
    const style = restored.annotations[0].style;
    expect(style.haloWidth).toBe(0);
    expect(style.haloColor).toBe('#ffffff');
    expect(style.shadowBlur).toBe(0);
    expect(style.shadowColor).toBe('#000000');
    expect(style.shadowOffsetX).toBe(0);
    expect(style.shadowOffsetY).toBe(0);
    expect(style.blendMode).toBe('normal');
  });

  it('defaults newer annotation style fields from older v1 project files', () => {
    const project = createEmptyProject('Legacy styles');
    const annotation = rectAnnotation();
    delete (annotation.style as Partial<typeof annotation.style>).fillPattern;
    delete (annotation.style as Partial<typeof annotation.style>).hatchColor;
    delete (annotation.style as Partial<typeof annotation.style>).hatchSpacing;
    delete (annotation.style as Partial<typeof annotation.style>).strokePattern;
    project.annotations.push(annotation);

    const restored = deserializeProject(JSON.stringify(project));
    expect(restored.annotations[0].style.fillPattern).toBe('none');
    expect(restored.annotations[0].style.hatchColor).toBe('#0f172a');
    expect(restored.annotations[0].style.hatchSpacing).toBe(10);
    expect(restored.annotations[0].style.strokePattern).toBe('solid');
  });

  it('defaults newer legend entry fill styles from older v1 project files', () => {
    const project = createEmptyProject('Legacy legend');
    const annotation = rectAnnotation();
    project.annotations.push({
      id: annotation.id,
      kind: 'legend',
      name: 'Legend',
      visible: annotation.visible,
      locked: annotation.locked,
      anchorMode: annotation.anchorMode,
      position: annotation.position,
      geoAnchor: annotation.geoAnchor,
      rotation: annotation.rotation,
      opacity: annotation.opacity,
      style: annotation.style,
      title: 'Legend',
      entries: [{ label: 'Industrial port', swatchColor: '#007aff', visible: true }],
      width: 200,
    });

    const restored = deserializeProject(JSON.stringify(project));
    const legend = restored.annotations[0];
    expect(legend.kind).toBe('legend');
    if (legend.kind !== 'legend') return;
    expect(legend.entries[0].fillStyle).toEqual({
      fillColor: '#007aff',
      fillPattern: 'none',
      hatchColor: '#0f172a',
      hatchSpacing: 10,
    });
    expect(legend.entries[0].symbol).toEqual({
      kind: 'fill',
      fillColor: '#007aff',
      fillPattern: 'none',
      hatchColor: '#0f172a',
      hatchSpacing: 10,
    });
  });

  it('preserves newer legend entry symbols from v1 project files', () => {
    const project = createEmptyProject('Typed legend');
    const annotation = rectAnnotation();
    project.annotations.push({
      id: annotation.id,
      kind: 'legend',
      name: 'Legend',
      visible: annotation.visible,
      locked: annotation.locked,
      anchorMode: annotation.anchorMode,
      position: annotation.position,
      geoAnchor: annotation.geoAnchor,
      rotation: annotation.rotation,
      opacity: annotation.opacity,
      style: annotation.style,
      title: 'Legend',
      entries: [
        {
          label: 'Trail',
          swatchColor: '#007aff',
          fillStyle: { fillColor: '#007aff', fillPattern: 'none', hatchColor: '#0f172a', hatchSpacing: 10 },
          symbol: { kind: 'line', strokeColor: '#34c759', strokeWidth: 4, strokePattern: 'dashed', brushPreset: 'marker' },
          visible: true,
        },
        {
          label: 'Capital',
          swatchColor: '#007aff',
          fillStyle: { fillColor: '#007aff', fillPattern: 'none', hatchColor: '#0f172a', hatchSpacing: 10 },
          symbol: { kind: 'pin', pinColor: '#ff3b30', pinIcon: 'star' },
          visible: true,
        },
      ],
      width: 200,
    });

    const restored = deserializeProject(JSON.stringify(project));
    const legend = restored.annotations[0];
    expect(legend.kind).toBe('legend');
    if (legend.kind !== 'legend') return;
    expect(legend.entries[0].symbol).toEqual({
      kind: 'line',
      strokeColor: '#34c759',
      strokeWidth: 4,
      strokePattern: 'dashed',
      brushPreset: 'marker',
    });
    expect(legend.entries[1].symbol).toEqual({
      kind: 'pin',
      pinColor: '#ff3b30',
      pinIcon: 'star',
    });
  });

  it('defaults engine/projection to mercator/null for older v1 project files missing the fields', () => {
    const project = createEmptyProject('Legacy engine') as unknown as {
      engine?: unknown;
      projection?: unknown;
    };
    delete project.engine;
    delete project.projection;

    const restored = deserializeProject(JSON.stringify(project));
    expect(restored.engine).toBe('mercator');
    expect(restored.projection).toBeNull();
  });

  it('round-trips a projected-engine document with a full ProjectionConfig', () => {
    const original = createEmptyProject('World map');
    original.engine = 'projected';
    original.projection = { ...DEFAULT_PROJECTION_CONFIG['equal-earth'], rotateLambda: -30, scale: 180 };

    const restored = deserializeProject(serializeProject(original));
    expect(restored).toEqual(original);
    expect(restored.projection).toEqual({
      id: 'equal-earth',
      rotateLambda: -30,
      parallel: undefined,
      scale: 180,
      center: [400, 300],
    });
  });

  it('forces projection to null when engine is mercator even if a stale projection is present', () => {
    const project = createEmptyProject('Stale projection') as unknown as {
      engine: string;
      projection: unknown;
    };
    project.engine = 'mercator';
    project.projection = { ...DEFAULT_PROJECTION_CONFIG['robinson'] };

    const restored = deserializeProject(JSON.stringify(project));
    expect(restored.projection).toBeNull();
  });

  it('repairs a missing or malformed projected-engine configuration', () => {
    const project = createEmptyProject('Damaged projection') as unknown as {
      engine: string;
      projection: unknown;
    };
    project.engine = 'projected';
    project.projection = {
      id: 'not-a-projection',
      rotateLambda: Number.NaN,
      scale: -5,
      center: ['bad', 250],
    };

    const restored = deserializeProject(JSON.stringify(project));
    expect(restored.projection).toEqual({
      ...DEFAULT_PROJECTION_CONFIG['equal-earth'],
      scale: 1,
      center: [400, 250],
    });
  });

  it('rejects invalid export frame dimensions', () => {
    const project = createEmptyProject();
    project.exportFrame.width = 0;
    expect(() => deserializeProject(JSON.stringify(project))).toThrow(/exportFrame/);

    project.exportFrame.width = 1600;
    project.exportFrame.height = Number.NaN;
    expect(() => deserializeProject(JSON.stringify(project))).toThrow(/exportFrame/);
  });
});
