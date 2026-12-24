import { test as base } from '@playwright/test';
import { stubBasemapHosts } from './basemapStub';

/** Playwright's `test`, with the third-party basemap hosts served locally. */
export const test = base.extend({
  context: async ({ context }, provide) => {
    if (process.env.E2E_LIVE_BASEMAP !== '1') await stubBasemapHosts(context);
    await provide(context);
  },
});

export { expect } from '@playwright/test';
