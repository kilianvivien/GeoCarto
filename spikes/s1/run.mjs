// Usage: node spikes/s1/run.mjs [screenshot.png], with a dev server on $BASE (default http://127.0.0.1:5173).
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
const page = await browser.newPage({ viewport: { width: 900, height: 1400 } });
page.on('pageerror', (error) => console.log('page error:', error.message));
await page.goto(`${process.env.BASE ?? 'http://127.0.0.1:5173'}/spikes/s1/index.html`);
await page.waitForFunction(() => 'report' in window);
console.log(JSON.stringify(await page.evaluate(() => window.report()), null, 2));
if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
await browser.close();
