import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createEmptyProject, type CartoProject } from './cartoproj';
import { sha256 } from './contentHash';
import { downgradeV2toV1, migrateV1toV2 } from './migrateV2';
import { deserializeProject } from './serialize';

/** Each file was written by the serializer of the release it is named after. */
const RELEASES = resolve(process.cwd(), 'tests/fixtures/releases');
const files = readdirSync(RELEASES);
const load = (file: string) => deserializeProject(readFileSync(resolve(RELEASES, file), 'utf8'));

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

describe('sha256', () => {
  it('agrees with the reference implementation at every padding boundary', () => {
    for (const text of ['', 'abc', 'é🗺️', ...[55, 56, 63, 64, 65, 119, 120, 5000].map((length) => 'x'.repeat(length))]) {
      expect(sha256(text)).toBe(createHash('sha256').update(text).digest('hex'));
    }
  });
});

describe('migrateV1toV2', () => {
  it('has a fixture from every released minor version', () => {
    expect([...new Set(files.map((file) => file.split('.').slice(0, 2).join('.')))].sort()).toEqual(['0.1', '0.2', '0.3', '0.4']);
  });

  it.each(files)('carries over everything in %s', (file) => {
    const project = deepFreeze(load(file));
    const migrated = migrateV1toV2(project);
    // Going back gives the same document, so nothing any renderer reads changed.
    expect(downgradeV2toV1(migrated)).toEqual({ project, lost: [] });
    // Pure: same input, same output, and it survives being written to a file.
    expect(migrateV1toV2(project)).toEqual(migrated);
    expect(JSON.parse(JSON.stringify(migrated))).toEqual(JSON.parse(JSON.stringify(migrateV1toV2(project))));
  });

  it.each(files)('stores shared data and images once in %s', (file) => {
    const migrated = migrateV1toV2(load(file));
    const [areas, outline, towns] = migrated.layers;
    expect(migrated.sources).toHaveLength(2);
    expect(outline.sourceId).toBe(areas.sourceId);
    expect(towns.sourceId).not.toBe(areas.sourceId);

    // Two image objects, the static basemap, and its locked copy: one picture.
    expect(migrated.assets).toHaveLength(1);
    expect(migrated.assets[0]).toMatchObject({ kind: 'image', mimeType: 'image/png' });
    const { assets, ...rest } = migrated;
    expect(JSON.stringify(rest)).not.toContain('data:image');
    expect(assets[0].id).toBe(`sha256-${sha256(assets[0].dataUrl)}`);
  });

  it('keeps an image placeholder without a picture, and an empty project', () => {
    const empty = createEmptyProject('Blank');
    expect(downgradeV2toV1(migrateV1toV2(empty)).project).toEqual(empty);
    const image = load('0.4.0.cartoproj').annotations.find((annotation) => annotation.kind === 'image')!;
    const placeholder: CartoProject = { ...empty, annotations: [{ ...image, src: '' } as typeof image] };
    const migrated = migrateV1toV2(placeholder);
    expect(migrated.assets).toEqual([]);
    expect(migrated.pages[0].annotations[0]).toMatchObject({ assetId: null });
    expect(downgradeV2toV1(migrated).project).toEqual(placeholder);
  });

  it('gives layers with equal ids their own sources', () => {
    const project = load('0.4.0.cartoproj');
    const [first, , towns] = project.layers;
    const migrated = migrateV1toV2({ ...project, layers: [first, { ...towns, id: first.id }] });
    expect(new Set(migrated.sources.map((source) => source.id)).size).toBe(2);
  });
});

describe('downgradeV2toV1', () => {
  it('names what a 0.4 copy leaves out', () => {
    const migrated = migrateV1toV2(load('0.4.0.cartoproj'));
    const [page] = migrated.pages;
    const richer = {
      ...migrated,
      theme: { colors: { accent: '#ff0000' }, fonts: {} },
      pages: [{ ...page, layerOverrides: { [migrated.layers[0].id]: { visible: false } } }, { ...page, id: 'page-2' }],
    };
    const { project, lost } = downgradeV2toV1(richer);
    expect(lost).toEqual(['pages', 'theme']);
    expect(project.layers.map((layer) => layer.visible)).toEqual([false, true, true]);
  });
});
