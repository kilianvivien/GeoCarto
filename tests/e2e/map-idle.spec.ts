import { test, expect } from './fixtures';
import { disableFileSystemAccess, openProjectFixture } from './helpers';

test('the map comes to rest with a hatched data layer, and keeps it across basemaps', async ({ page }) => {
  await disableFileSystemAccess(page);
  await page.goto('/');
  await openProjectFixture(page, 'parity.cartoproj');
  const drawn = () =>
    page.evaluate(() => {
      const map = window.__mapInstance.getState().map!;
      return Boolean(map.getLayer('gc:areas:fill')) && map.queryRenderedFeatures({ layers: ['gc:areas:fill'] }).length;
    });
  await expect.poll(drawn).toBe(1);

  // A map that keeps redrawing drains the battery and never reports `idle`.
  const framesInASecond = () =>
    page.evaluate(async () => {
      const map = window.__mapInstance.getState().map!;
      let frames = 0;
      const count = () => (frames += 1);
      map.on('render', count);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      map.off('render', count);
      return frames;
    });
  await expect.poll(framesInASecond).toBe(0);

  // Switching the basemap rebuilds the style: the layer has to come back.
  await page.evaluate(() =>
    window.__documentStore.getState().setBasemap({
      kind: 'style-json', name: 'Grey', attribution: '',
      styleJson: JSON.stringify({ version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#dddddd' } }] }),
    }),
  );
  await expect.poll(() => page.evaluate(() => Boolean(window.__mapInstance.getState().map!.getLayer('bg')))).toBe(true);
  await expect.poll(drawn).toBe(1);
  await expect.poll(framesInASecond).toBe(0);
});
