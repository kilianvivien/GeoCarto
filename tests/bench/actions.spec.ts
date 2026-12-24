import type { Page } from '@playwright/test';
import { test, expect } from '../e2e/fixtures';
import { disableFileSystemAccess, importGeoJsonFixture, lockMap, readFixture } from '../e2e/helpers';
import type { Measurement } from './reporter';

/**
 * How long the actions people repeat all day take. Every benchmark also checks
 * that the action happened, so a broken feature cannot pass as a fast one.
 */

const LARGE_LAYER_FEATURES = 36_000;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

function record(name: string, samples: number[]): void {
  const measurement: Measurement = { name, value: median(samples), unit: 'ms', samples: samples.length };
  test.info().annotations.push({ type: 'measurement', description: JSON.stringify(measurement) });
}

/** Time between painted frames while `during` runs. */
async function frameTimes(page: Page, during: () => Promise<void>): Promise<number[]> {
  await page.evaluate(() => {
    const frames: number[] = [];
    let last = performance.now();
    const tick = (now: number) => {
      frames.push(now - last);
      last = now;
      if ((window as { benchRunning?: boolean }).benchRunning) requestAnimationFrame(tick);
    };
    Object.assign(window, { benchFrames: frames, benchRunning: true });
    requestAnimationFrame(tick);
  });
  await during();
  return page.evaluate(() => {
    const state = window as { benchRunning?: boolean; benchFrames?: number[] };
    state.benchRunning = false;
    return state.benchFrames!.slice(2);
  });
}

async function drag(page: Page, from: { x: number; y: number }, by: { x: number; y: number }, steps: number): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + by.x, from.y + by.y, { steps });
  await page.mouse.up();
}

async function openWithLargeLayer(page: Page, limit = Infinity): Promise<void> {
  await disableFileSystemAccess(page);
  await page.goto('/');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  const json = readFixture('large.geojson');
  await page.evaluate(
    async ({ json, limit }) => {
      const collection = JSON.parse(json);
      collection.features = collection.features.slice(0, limit);
      collection.features.forEach((feature: { id: number }, index: number) => (feature.id = index));
      const store = window.__documentStore.getState();
      store.replaceProject({
        ...store.project,
        mode: 'editing',
        viewport: { center: [0, 20], zoom: 1.5, bearing: 0, pitch: 0 },
        basemap: { kind: 'empty', name: 'Empty', attribution: '' },
        layers: [
          {
            id: 'large', kind: 'geojson', name: 'Large', visible: true, locked: false,
            geometry: 'mixed', featureCount: collection.features.length, data: collection, renderStrategy: 'vector',
            style: {
              fillColor: '#007aff', fillOpacity: 0.4, featureFillColors: {}, featureFillStyles: {}, fillPattern: 'none',
              hatchColor: '#0f172a', hatchSpacing: 10, strokeColor: '#007aff', strokeWidth: 1, pointColor: '#007aff',
              pointRadius: 4, showPoints: true,
              dataStyle: {
                kind: 'choropleth', attribute: 'population', method: 'quantile', classCount: 5,
                breaks: [200_000, 400_000, 600_000, 800_000], paletteId: 'blues', reverse: false, missingColor: '#cccccc',
              },
            },
          },
        ],
      });
    },
    { json, limit },
  );
  // Ready once the map has actually drawn the layer.
  await page.waitForFunction(() => {
    const map = window.__mapInstance.getState().map;
    return Boolean(map?.getLayer('gc:large:circle')) && map!.queryRenderedFeatures({ layers: ['gc:large:circle'] }).length > 100;
  }, undefined, { timeout: 15_000 });
}

test('cold start, cached', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.maplibregl-canvas')).toBeVisible();
  const samples: number[] = [];
  for (let i = 0; i < 7; i += 1) {
    await page.goto('about:blank');
    await page.goto('/', { waitUntil: 'commit' });
    // Usable means the map is mounted and the interface answers.
    await page.waitForFunction(() => document.querySelector('.maplibregl-canvas') && document.querySelector('[role=application]'), undefined, { polling: 'raf' });
    samples.push(await page.evaluate(() => performance.now()));
  }
  record('cold start, cached', samples);
});

test('pan a map with 10,000 features', async ({ page }) => {
  await openWithLargeLayer(page, 10_000);
  const center = () => page.evaluate(() => window.__mapInstance.getState().map!.getCenter().lng);
  // An empty basemap has a fixed camera, so pan the way the app does it itself.
  const before = await center();
  const samples = await page.evaluate(async () => {
    const map = window.__mapInstance.getState().map!;
    const times: number[] = [];
    let last = performance.now();
    for (let i = 0; i < 90; i += 1) {
      map.panBy([4, 0], { duration: 0 });
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      times.push(now - last);
      last = now;
    }
    return times;
  });
  expect(Math.abs((await center()) - before)).toBeGreaterThan(10);
  record('pan, 10k features, per frame', samples);
});

test('drag one of 200 annotations', async ({ page }) => {
  await disableFileSystemAccess(page);
  await page.goto('/');
  await lockMap(page);
  await page.evaluate(() => {
    const store = window.__documentStore.getState();
    const style = {
      fillColor: '#ffcc00', fillPattern: 'none', hatchColor: '#0f172a', hatchSpacing: 10, strokeColor: '#0f172a', strokeWidth: 2,
      strokePattern: 'solid', textColor: '#111827', textSize: 12, fontFamily: 'Arial', pinColor: '#ff3b30', pinIcon: 'star',
      haloColor: '#ffffff', haloWidth: 0, shadowColor: '#000000', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0,
      blendMode: 'normal', brushPreset: 'round',
    };
    const annotations = Array.from({ length: 200 }, (_, i) => {
      const base = {
        id: `a${i}`, name: `A${i}`, visible: true, locked: false, anchorMode: 'canvas', geoAnchor: null, rotation: 0, opacity: 1, style,
        position: { x: 30 + (i % 20) * 38, y: 90 + Math.floor(i / 20) * 45 },
      };
      if (i % 3 === 0) return { ...base, kind: 'pin', label: `P${i}`, size: 18 };
      return i % 3 === 1 ? { ...base, kind: 'rectangle', width: 26, height: 26, cornerRadius: 4 } : { ...base, kind: 'text', text: `T${i}`, width: 60 };
    });
    store.replaceProject({ ...store.project, annotations: annotations as unknown as typeof store.project.annotations });
  });
  await expect(page.getByTestId('annotation-stage')).toBeVisible();
  const position = () => page.evaluate(() => window.__documentStore.getState().project.annotations.find((item) => item.id === 'a1')!.position);
  const stage = (await page.getByTestId('annotation-stage').boundingBox())!;
  const start = await position();
  const grab = { x: stage.x + start.x + 13, y: stage.y + start.y + 13 };
  await page.mouse.click(grab.x, grab.y);
  const samples = await frameTimes(page, () => drag(page, grab, { x: 180, y: 120 }, 60));
  const end = await position();
  expect(end.x - start.x).toBeGreaterThan(120);
  record('drag 1 of 200 annotations, per frame', samples);
});

test('move one feature of a 36,000-feature layer', async ({ page }) => {
  await openWithLargeLayer(page);
  const samples: number[] = [];
  for (let i = 0; i < 9; i += 1) {
    samples.push(
      await page.evaluate(async (step) => {
        const map = window.__mapInstance.getState().map!;
        const store = window.__documentStore.getState();
        const layer = store.project.layers[0];
        const index = layer.data.features.findIndex((feature) => feature.geometry.type === 'Point');
        const target: [number, number] = [-20 + step * 5, 30];
        const start = performance.now();
        const features = layer.data.features.slice();
        features[index] = { ...features[index], geometry: { type: 'Point', coordinates: target } };
        store.commitLayerFeatures(layer.id, { ...layer.data, features });
        // Settled when the map shows the feature where it was put.
        for (;;) {
          await new Promise(requestAnimationFrame);
          const at = map.project(target);
          const hits = map.queryRenderedFeatures([[at.x - 1, at.y - 1], [at.x + 1, at.y + 1]], { layers: ['gc:large:circle'] });
          if (hits.some((hit) => hit.properties.id === features[index].properties!.id)) return performance.now() - start;
          if (performance.now() - start > 10_000) throw new Error('the moved feature never appeared');
        }
      }, i),
    );
  }
  record('move 1 feature of 36k, settled', samples);
});

test('drag a style slider on a 36,000-feature choropleth', async ({ page }) => {
  await openWithLargeLayer(page);
  expect(await page.evaluate(() => window.__documentStore.getState().project.layers[0].featureCount)).toBeGreaterThan(LARGE_LAYER_FEATURES * 0.9);
  const samples = await page.evaluate(async () => {
    const map = window.__mapInstance.getState().map!;
    const times: number[] = [];
    for (let i = 0; i < 40; i += 1) {
      const opacity = 0.3 + i * 0.01;
      const start = performance.now();
      window.__documentStore.getState().updateLayerStyle('large', { fillOpacity: opacity });
      // React applies the change in its own task; wait for it to reach the map.
      while (map.getPaintProperty('gc:large:fill', 'fill-opacity') !== opacity) {
        if (performance.now() - start > 5_000) throw new Error('the opacity never reached the map');
        await new Promise((resolve) => setTimeout(resolve));
      }
      times.push(performance.now() - start);
      await new Promise(requestAnimationFrame);
    }
    return times;
  });
  record('style slider step, 36k choropleth', samples);
});

test('import a 10 MB file', async ({ page }) => {
  const samples: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    await page.goto('/');
    await lockMap(page);
    const start = Date.now();
    await importGeoJsonFixture(page, 'large.geojson');
    await expect(page.getByTestId('feature-count')).toHaveText(/3\d[,\s]?\d{3} features/, { timeout: 30_000 });
    samples.push(Date.now() - start);
  }
  record('import 10 MB GeoJSON', samples);
});

test('save and export with the 36,000-feature layer', async ({ page }) => {
  await openWithLargeLayer(page);
  const saves: number[] = [];
  const exports: number[] = [];
  for (let i = 0; i < 3; i += 1) {
    let start = Date.now();
    const [saved] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('ControlOrMeta+s')]);
    let size = 0;
    for await (const chunk of await saved.createReadStream()) size += (chunk as Buffer).length;
    saves.push(Date.now() - start);
    expect(saved.suggestedFilename()).toMatch(/\.cartoproj$/);
    expect(size).toBeGreaterThan(9 * 1024 * 1024);

    await page.getByRole('button', { name: 'Export (⌘E)' }).click();
    const dialog = page.getByRole('dialog', { name: 'Export image' });
    start = Date.now();
    const [exported] = await Promise.all([
      page.waitForEvent('download'),
      dialog.getByRole('button', { name: 'Export', exact: true }).click(),
    ]);
    let bytes = 0;
    for await (const chunk of await exported.createReadStream()) bytes += (chunk as Buffer).length;
    exports.push(Date.now() - start);
    // An empty map compresses to a few kilobytes.
    expect(bytes).toBeGreaterThan(100_000);
    await expect(dialog).toBeHidden();
  }
  record('save a 10 MB project', saves);
  record('export PNG with 36k features', exports);
});
