// Project colours (#650): Settings offers the six lines; a project's swatch strokes its stored line.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, dispatch } from '../shell/helpers';

test.use({ colorScheme: 'dark' });

const rgb = (hex: string): string =>
  `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;

/** The stroke of a project's first rail row swatch, as painted. */
async function swatch(page: Page, id: string): Promise<string> {
  // The sidebar only shows outside Settings.
  await page.evaluate(() => (window.__kelta!.stores.ui.settings = null));
  return page
    .locator(`[data-testid="sidebar-tab"][data-project-id="${id}"] [data-testid="line-swatch"] line`)
    .first()
    .evaluate((el) => getComputedStyle(el).stroke);
}

async function editProject(page: Page, name: string): Promise<void> {
  await dispatch(page, 'settings.open', { section: 'projects' });
  await page.getByRole('button', { name: `Edit ${name}` }).click();
}

test('Settings offers the six project lines; the rail swatch strokes the stored line, a legacy hex stays painted', async ({
  page,
}) => {
  await boot(page);
  // Shop's sample colour is a custom hex: it stays painted as typed.
  await expect.poll(() => swatch(page, 'shop')).toBe(rgb('#e07a5f'));

  await editProject(page, 'Shop');
  await expect(page.locator('[data-line]')).toHaveCount(6);
  await expect(page.locator('[data-slot]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Violet', exact: true }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await callsOf(page, 'project_update')).at(-1)?.args)
    .toMatchObject({ id: 'shop', patch: { color: 'line:violet' } });
  await expect.poll(() => swatch(page, 'shop')).toBe(rgb('#9c7cff'));
});
