// `app.tracker_views` (#572): off by default, Queue, Tickets and Pull requests leave the rail, the
// palette and the keys; the toggle in Settings › General brings them back without a reload.
import { expect, test, type Page } from '@playwright/test';

import { boot, dispatch, withTracker } from '../shell/helpers';

const view = (page: Page) => page.evaluate(() => window.__kelta!.stores.ui.view);
const toggle = (page: Page) => page.locator('[data-path="app.tracker_views"]').getByRole('switch');

async function flip(page: Page): Promise<void> {
  await dispatch(page, 'settings.open', { section: 'general' });
  await toggle(page).click({ force: true });
  await page.keyboard.press('Escape');
}

test('off by default: no tracker rows, commands or keys; the toggle brings them back live', async ({
  page,
}) => {
  await boot(page, 'macos');
  for (const id of ['sidebar-inbox', 'sidebar-tickets', 'sidebar-reviews'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByTestId('sidebar-workflows')).toBeVisible();

  const find = async (label: string): Promise<void> => {
    await page.keyboard.press('Meta+K');
    await page.getByTestId('palette').waitFor();
    await page.getByTestId('palette-input').fill(label);
  };
  for (const label of ['Open Queue', 'Open tickets', 'Open pull requests']) {
    await find(label);
    await expect(page.getByTestId('palette-item').getByText(label, { exact: true })).toHaveCount(0);
    await page.keyboard.press('Escape');
  }
  await page.keyboard.press('Meta+Shift+B');
  await expect.poll(() => view(page)).toBeNull();

  await flip(page);
  for (const id of ['sidebar-inbox', 'sidebar-tickets', 'sidebar-reviews'])
    await expect(page.getByTestId(id)).toBeVisible();
  await find('Open Queue');
  await expect(page.getByTestId('palette-item').getByText('Open Queue', { exact: true })).not.toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+Shift+B');
  await expect.poll(() => view(page)).toBe('tickets');
});

test('turning it off leaves a hidden view for the project', async ({ page }) => {
  await withTracker(page);
  await boot(page, 'macos');
  await dispatch(page, 'inbox.open');
  await expect.poll(() => view(page)).toBe('now');
  await flip(page);
  await expect.poll(() => view(page)).toBeNull();
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`Settings › General: the Workspace group comes first, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await boot(page, 'macos');
    await dispatch(page, 'settings.open', { section: 'general' });
    const first = page.getByTestId('copy-group').first();
    await expect(first).toContainText('Workspace');
    await expect(first).toContainText('Tickets and pull requests');
    await page.screenshot({ path: test.info().outputPath(`settings-general-${colorScheme}.png`) });
  });
