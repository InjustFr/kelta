import { expect, test } from '@playwright/test';
import { boot, callsOf, unhost } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

test('no tab list or tool strip in the view header; a work tab shows its key in the header title', async ({
  page,
}) => {
  await boot(page);
  const bar = page.getByTestId('view-header');
  await expect(page.getByTestId('view-header-title')).toContainText('SHOP-142');
  await expect(bar.locator('[role="tab"]')).toHaveCount(0);
  await expect(page.getByTestId('tool-strip')).toHaveCount(0);
  await expect(bar.locator('button')).toHaveCount(1);
  await expect(bar.getByRole('button', { name: 'Info' })).toBeVisible();
});

test('a sidebar row closes with a middle click, after the tab confirm', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await unhost(page);
  const rows = page.locator('[data-testid="sidebar-session"][data-tab-id="shop-t1"]');
  await expect(rows.first()).toBeVisible();
  await rows.first().click({ button: 'middle' });
  await page.getByRole('button', { name: 'Close tab, keep sessions' }).click();
  await expect(rows).toHaveCount(0);
});

test('⌥⌘1 opens the first tool zoomed in the current tab, and again hides it (#412)', async ({ page }) => {
  await boot(page, 'macos');
  const activeTab = () => page.evaluate(() => window.__kelta!.stores.layout.get('shop')!.active_tab);
  const tab = await activeTab();
  const panes = page.locator('[data-testid="pane"]:not(.hidden)');
  const before = await panes.count();
  await page.keyboard.press('Meta+Alt+Digit1');
  await expect(page.locator('[data-testid="pane"][data-zoomed="true"][data-focused="true"]')).toHaveCount(1);
  expect(await activeTab()).toBe(tab);
  expect((await callsOf(page, 'tool_open'))[0]?.args).toMatchObject({
    project_id: 'shop',
    tool_id: 'lazydocker',
    placement: 'split_right',
  });
  await expect(page.getByTestId('context-return')).toHaveCount(0);
  await page.keyboard.press('Meta+Alt+Digit1');
  await expect(page.locator('[data-testid="pane"][data-zoomed="true"]')).toHaveCount(0);
  await expect(panes).toHaveCount(before);
  expect(await activeTab()).toBe(tab);
});
