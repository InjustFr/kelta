// The Terminals view title carries the Signal wide type (#883) without taking terminal space.
import { expect, test } from '@playwright/test';

import { boot } from './helpers';

const TOP_ON_MAIN = { '1440x900': 84, '1000x700': 80 } as const;
const MAX_SHIFT = 8;

for (const [size, viewport] of [
  ['1440x900', { width: 1440, height: 900 }],
  ['1000x700', { width: 1000, height: 700 }],
] as const) {
  test.describe(size, () => {
    test.use({ viewport });

    test('the Terminals title computes the wide face and the terminal area stays put', async ({ page }) => {
      await boot(page);
      const text = page.getByTestId('view-header-title').locator('.text');
      const top = (await page.getByTestId('workspace').boundingBox())!.y;
      await expect(text).toHaveCSS('font-stretch', '112%');
      await expect(text).toHaveCSS('font-size', '20px');
      expect(top - TOP_ON_MAIN[size]).toBeLessThanOrEqual(MAX_SHIFT);
    });
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`shot: Terminals header, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await boot(page);
    await page.screenshot({ path: test.info().outputPath(`terminals-${colorScheme}.png`) });
  });
}
