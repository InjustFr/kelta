// The app header (#655): the mark, Home, Terminals with its count, Find work and New; nothing else.
import { expect, test } from '@playwright/test';

import { boot, customChrome } from './helpers';

test.describe('app header', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the header shows the mark, Home, Terminals with its count, Find work and New, nothing else', async ({
    page,
  }) => {
    await boot(page);
    const h = page.getByTestId('app-header');
    await expect(h.getByTestId('mark')).toHaveText('Kelta');
    await expect(page.getByTestId('header-terminals')).toHaveText(/^Terminals\s*9$/);
    await expect(page.getByTestId('header-home-count')).toHaveText('7');
    expect(
      await h
        .locator('button, a[href], input, select, [role="tab"]')
        .evaluateAll((es) => es.map((e) => (e as HTMLElement).dataset.testid)),
    ).toEqual(['header-home', 'header-terminals', 'header-find', 'header-new']);
    await expect(h).toHaveText(/^\s*Kelta\s*Home\s*7\s*Terminals\s*9\s*Find work\s*New work\s*$/);
    expect((await h.boundingBox())!.height).toBe(44);
    await expect(h.locator('kbd, .k-kbd')).toHaveCount(0); // keys show in tooltips only
    await expect(page.getByTestId('header-find')).toHaveAttribute('title', /^Find work \(.+\)$/);
    await expect(page.getByTestId('header-new')).toHaveAttribute('title', /^New work \(.+\)$/);
    await expect(page.getByTestId('header-terminals')).toHaveAttribute('aria-current', 'page');

    await page.getByTestId('header-home').click();
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'overview');
    await expect(page.getByTestId('header-home')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('sidebar')).toHaveCount(0);

    await page.getByTestId('header-find').click();
    await expect(page.getByTestId('palette')).toBeVisible();
    await page.keyboard.press('Escape');

    await page.getByTestId('header-new').click();
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.overlay)).toBe('capture');
    await page.keyboard.press('Escape');
  });

  test('Home has no sidebar; the Terminals view lists the open terminals with their status words', async ({
    page,
  }) => {
    await boot(page);
    await page.getByTestId('header-home').click();
    await expect(page.getByTestId('sidebar')).toHaveCount(0);
    await expect(page.getByTestId('home-pane')).toBeVisible();

    await page.getByTestId('header-terminals').click();
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(page.getByTestId('sidebar-tab')).toHaveCount(9);
    const row = (tab: string) => page.locator(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`);
    const status = (tab: string) => row(tab).getByTestId('sidebar-tab-status');
    await expect(status('shop-t1')).toHaveText('Working');
    await expect(status('billing-t1')).toHaveText('Needs you');
    await expect(status('kt-t1')).toHaveText('Your turn');
    await expect(status('shop-t2')).toHaveCount(0);
    expect((await row('shop-t1').boundingBox())!.height).toBe(32);
  });
});

// One line at 900x600, in every language and with the macOS traffic lights over its left end.
for (const locale of ['en-US', 'fr-FR', 'de-DE']) {
  for (const mac of [false, true]) {
    test.describe(`${locale}${mac ? ', macOS custom chrome' : ''} at 900x600`, () => {
      test.use({ locale, viewport: { width: 900, height: 600 } });

      test('the header fits on one line', async ({ page }) => {
        if (mac) await customChrome(page);
        await boot(page, mac ? 'macos' : 'linux');
        const h = page.getByTestId('app-header');
        const hb = (await h.boundingBox())!;
        expect(hb.height).toBe(40);
        for (const id of ['mark', 'header-home', 'header-terminals', 'header-find', 'header-new']) {
          const b = (await page.getByTestId(id).boundingBox())!;
          expect(b.y, id).toBeGreaterThanOrEqual(hb.y);
          expect(b.y + b.height, id).toBeLessThanOrEqual(hb.y + hb.height);
          expect(b.x + b.width, id).toBeLessThanOrEqual(hb.x + hb.width);
        }
        expect(await h.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
        expect(
          await page
            .getByTestId('header-find')
            .locator('.label')
            .evaluate((e) => e.scrollWidth <= e.clientWidth),
        ).toBe(true);
      });
    });
  }
}
