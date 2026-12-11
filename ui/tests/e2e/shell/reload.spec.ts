// A page reload (the desktop reloads a page that stopped answering, #936) comes back where it was.
import { expect, test, type Page } from '@playwright/test';

import { boot, waitForAttached } from './helpers';

const panes = (page: Page) => page.locator('[data-testid="workspace"] [data-testid="pane"]');

test('a reload on a session page comes back to it, terminal attached', async ({ page }) => {
  await boot(page);
  const second = panes(page).nth(1);
  const id = await second.getAttribute('data-pane-id');
  await second.getByTestId('pane-header').click();
  await expect
    .poll(() => page.evaluate(() => window.__kelta!.stores.layout.get('shop')?.tabs.length))
    .toBeTruthy();
  const focused = (): Promise<string | null | undefined> =>
    page.evaluate(() => {
      const l = window.__kelta!.stores.layout.get('shop');
      return l?.tabs.find((t) => t.id === l.active_tab)?.focused_pane;
    });
  await expect.poll(focused).toBe(id);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('kelta.place.v1'))).toContain(id!);

  await page.reload();
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  await waitForAttached(page, 2);

  await expect.poll(focused).toBe(id);
  expect(await page.evaluate(() => window.__kelta!.stores.ui.view)).toBeNull();
});
