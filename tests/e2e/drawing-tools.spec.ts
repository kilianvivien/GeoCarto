import type { Page } from '@playwright/test';
import { test, expect } from './fixtures';
import { clickAnnotationStage, disableFileSystemAccess, expectNoConsoleErrors, lockMap } from './helpers';

const chooseTool = (page: Page, name: string) => page.getByRole('button', { name: new RegExp(`^${name} \\(`) }).click();
const annotations = (page: Page) => page.evaluate(() => window.__documentStore.getState().project.annotations);
const selection = (page: Page) => page.evaluate(() => window.__documentStore.getState().selectedAnnotationIds);

async function drag(page: Page, from: [number, number], to: [number, number]) {
  const box = (await page.getByTestId('annotation-stage').boundingBox())!;
  await page.mouse.move(box.x + from[0], box.y + from[1]);
  await page.mouse.down();
  await page.mouse.move(box.x + (from[0] + to[0]) / 2, box.y + (from[1] + to[1]) / 2, { steps: 4 });
  await page.mouse.move(box.x + to[0], box.y + to[1], { steps: 4 });
  await page.mouse.up();
}

test.beforeEach(async ({ page }) => {
  await disableFileSystemAccess(page);
  await page.goto('/');
  await lockMap(page);
});

test('polygons, arrows, and brush strokes are drawn with the mouse', async ({ page }) => {
  const noConsoleErrors = await expectNoConsoleErrors(page);

  await chooseTool(page, 'Polygon');
  await clickAnnotationStage(page, 200, 150);
  await clickAnnotationStage(page, 300, 150);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  expect(await annotations(page)).toHaveLength(0);

  await chooseTool(page, 'Polygon');
  for (const [x, y] of [[200, 150], [300, 150], [300, 250]]) await clickAnnotationStage(page, x, y);
  await page.keyboard.press('Enter');
  const [polygon] = await annotations(page);
  expect(polygon).toMatchObject({ kind: 'polygon', points: [0, 0, 100, 0, 100, 100] });

  for (const [x, y] of [[400, 150], [500, 150]]) await clickAnnotationStage(page, x, y);
  const box = (await page.getByTestId('annotation-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 500, box.y + 250);
  expect(await annotations(page)).toHaveLength(2);

  await chooseTool(page, 'Arrow');
  await clickAnnotationStage(page, 200, 350);
  await clickAnnotationStage(page, 320, 380);
  expect((await annotations(page))[2]).toMatchObject({ kind: 'arrow', points: [0, 0, 120, 30] });

  await chooseTool(page, 'Brush');
  await drag(page, [400, 350], [520, 400]);
  const stroke = (await annotations(page))[3];
  expect(stroke).toMatchObject({ kind: 'line', lineRole: 'brush' });
  expect(stroke).not.toHaveProperty('pressures', expect.anything());
  noConsoleErrors();
});

test('objects are selected with a box, moved, and resized', async ({ page }) => {
  await chooseTool(page, 'Rectangle');
  await clickAnnotationStage(page, 200, 150);
  await chooseTool(page, 'Rectangle');
  await clickAnnotationStage(page, 450, 320);
  const [first, second] = await annotations(page);

  await chooseTool(page, 'Marquee');
  await drag(page, [150, 100], [400, 280]);
  expect(await selection(page)).toEqual([first.id]);
  await chooseTool(page, 'Marquee');
  await page.keyboard.down('Shift');
  await drag(page, [420, 300], [640, 440]);
  await page.keyboard.up('Shift');
  expect(await selection(page)).toEqual([first.id, second.id]);

  // Both move together, by as much as the pointer or up to a guide close by.
  await drag(page, [230, 180], [290, 217]);
  const moved = await annotations(page);
  const steps = moved.map((item, index) => ({
    x: item.position.x - [first, second][index].position.x,
    y: item.position.y - [first, second][index].position.y,
  }));
  expect(steps[0].x).toBeCloseTo(steps[1].x);
  expect(steps[0].y).toBeCloseTo(steps[1].y);
  expect(Math.abs(steps[0].x - 60)).toBeLessThanOrEqual(8);
  expect(Math.abs(steps[0].y - 37)).toBeLessThanOrEqual(8);

  await page.evaluate((id) => window.__documentStore.getState().selectAnnotation(id), first.id);
  const before = moved[0] as typeof first & { width: number; height: number };
  const corner: [number, number] = [before.position.x + before.width, before.position.y + before.height];
  await drag(page, corner, [corner[0] + 40, corner[1] + 40]);
  const resized = (await annotations(page))[0] as typeof before;
  expect(resized.width).toBeGreaterThan(before.width + 20);
  expect(resized.position.x).toBeCloseTo(before.position.x);
});

test('text and comments are edited on the canvas', async ({ page }) => {
  await chooseTool(page, 'Text');
  await clickAnnotationStage(page, 240, 200);
  await page.keyboard.press('Enter');
  const field = page.getByTestId('annotation-stage').locator('textarea, input').first();
  await field.fill('Harbour');
  await clickAnnotationStage(page, 600, 420);
  await expect.poll(async () => (await annotations(page))[0]).toMatchObject({ kind: 'text', text: 'Harbour' });
  await expect(field).toHaveCount(0);

  const box = (await page.getByTestId('annotation-stage').boundingBox())!;
  await page.mouse.dblclick(box.x + 250, box.y + 208);
  await field.fill('Something else');
  await page.keyboard.press('Escape');
  await expect(field).toHaveCount(0);
  expect((await annotations(page))[0]).toMatchObject({ text: 'Harbour' });

  await chooseTool(page, 'Comment');
  await clickAnnotationStage(page, 400, 300);
  await expect(page.getByTestId('annotation-stage').locator('textarea')).toBeVisible();
});
