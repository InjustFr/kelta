// The Story panel (#423): closed by default (#576), docked on the right of a work tab from 1280px; Info and
// `work.story` toggle it per tab, its width and open state survive a reload, and Log opens on a failed start. Below
// 1280px it floats over the panes instead (#552).
import { expect, test, type Page } from '@playwright/test';

import { boot, withTracker } from '../shell/helpers';

test.beforeEach(({ page }) => withTracker(page));

const panel = (page: Page) => page.getByTestId('story-panel');
const info = (page: Page) => page.getByTestId('view-header').getByRole('button', { name: 'Info' });
const width = async (page: Page): Promise<number> => Math.round((await panel(page).boundingBox())!.width);
const reload = async (page: Page): Promise<void> => {
  await page.reload();
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
};

test.use({ viewport: { width: 1440, height: 900 } });

test('SHOP-142: closed by default; Info and Ctrl+Shift+I toggle it; width and open state survive a reload', async ({
  page,
}) => {
  await boot(page);
  await expect(panel(page)).toBeHidden();
  await info(page).click();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).getByTestId('story-claude')).toHaveAttribute('open', '');
  await expect(panel(page).getByTestId('story-log')).not.toHaveAttribute('open', '');
  expect(await width(page)).toBe(340);

  const edge = page.getByTestId('story-edge');
  await edge.focus();
  await page.keyboard.press('Shift+ArrowLeft');
  await expect.poll(() => width(page)).toBe(404);

  // Outside a terminal: a focused terminal on Linux keeps plain Ctrl+letter.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Control+Shift+I');
  await expect(panel(page)).toBeHidden();
  // Another tab keeps its own state.
  await page.locator('[data-testid="sidebar-tab"][data-tab-id="billing-t1"]').click();
  await expect(panel(page)).toBeHidden();

  await reload(page);
  await page.locator('[data-testid="sidebar-tab"][data-tab-id="shop-t1"]').click();
  await expect(page.getByTestId('work-header')).toBeVisible();
  await expect(panel(page)).toBeHidden();
  await info(page).click();
  await expect(panel(page)).toBeVisible();
  expect(await width(page)).toBe(404);
});

test('4567: Log opens by itself on the failed step; Skip step clears it', async ({ page }) => {
  await boot(page);
  await page.locator('[data-testid="sidebar-tab"][data-tab-id="billing-t1"]').click();
  await info(page).click();
  const log = panel(page).getByTestId('story-log');
  await expect(log).toHaveAttribute('open', '');
  await expect(log).toContainText('failed');
  await log.getByRole('button', { name: 'Skip step' }).click();
  await expect(log).not.toHaveAttribute('open', '');
});

test('a narrow window starts with the panel closed', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await boot(page);
  await expect(page.getByTestId('work-header')).toBeVisible();
  await expect(panel(page)).toBeHidden();
});

test('below 1280 work.story floats the panel over the panes; Esc closes it', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await boot(page);
  await expect(panel(page)).toBeHidden();
  const boxes = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="pane"]')].map((e) => {
        const r = e.getBoundingClientRect();
        return [r.x, r.y, r.width, r.height];
      }),
    );
  const before = await boxes();
  const toggle = async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+I');
  };
  await toggle();
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toBeFocused();
  expect(await boxes()).toEqual(before);
  const panes = (await page.getByTestId('panes').boundingBox())!;
  expect((await panel(page).boundingBox())!.width).toBeLessThanOrEqual(panes.width / 2 + 1);
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await toggle();
  await expect(panel(page)).toBeVisible();
  await page
    .locator('[data-testid="pane"]')
    .first()
    .click({ position: { x: 20, y: 60 } });
  await expect(panel(page)).toBeHidden();
});
