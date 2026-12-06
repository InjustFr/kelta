// The view header and the sidebar footer replace the top bar and the status bar (#574, DIRECTION §4, §8).
import { expect, test } from '@playwright/test';

import { boot, customChrome, dispatch } from './helpers';

test('no top bar or status bar; the footer shows the Claude slots; ⌘K and ⌘⌃← still work', async ({
  page,
}) => {
  await boot(page, 'macos');
  for (const id of ['contextbar', 'statusbar', 'context-bar', 'status-bar', 'update-banner'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByTestId('view-header')).toBeVisible();
  await expect(page.getByTestId('sidebar-usage')).toContainText(/Claude \d+\/\d+/);

  await page.keyboard.press('Meta+k');
  await page.getByTestId('palette').waitFor();
  await page.keyboard.press('Escape');

  await page.getByTestId('sidebar-overview').click();
  await expect(page.getByTestId('view-header-title')).toHaveText('Overview');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Meta+Control+ArrowLeft');
  await expect(page.getByTestId('global-host')).toHaveCount(0);
  await expect(page.getByTestId('workspace')).toBeVisible();
});

// Project captions are fold buttons and project rows are list rows: neither counts as chrome.
test('boot screen: at most 6 chrome controls, list rows aside', async ({ page }) => {
  await boot(page);
  const n = await page.evaluate(
    () =>
      [
        ...document.querySelectorAll(
          '[data-testid="sidebar"] :is(button,input,select,[role="tab"]), [data-testid="view-header"] :is(button,input,select,[role="tab"])',
        ),
      ].filter((e) => !e.closest('[data-testid="sidebar-group"]') && (e as HTMLElement).checkVisibility())
        .length,
  );
  expect(n).toBeLessThanOrEqual(6);
});

test('Linux custom decorations: the window buttons sit at the right end of the view header', async ({
  page,
}) => {
  await customChrome(page);
  await boot(page);
  const h = page.getByTestId('view-header');
  await expect(h.getByRole('button', { name: 'Close window' })).toBeVisible();
  await expect(h.locator('button').last()).toHaveAccessibleName('Close window');
  await dispatch(page, 'settings.open');
  await expect(page.getByTestId('view-header-title')).toHaveText('Settings');
});

// Screenshots for the PR: CHROME_SHOTS=1 pnpm exec playwright test chrome.spec.ts -g shots (browser mode draws no
// macOS traffic lights; the sidebar's 40px top shows where they go).
for (const platform of ['macos', 'linux'] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`shots: boot and Settings, ${platform} chrome, ${colorScheme}`, async ({ page }) => {
      test.skip(!process.env.CHROME_SHOTS, 'set CHROME_SHOTS=1 to capture the chrome screenshots');
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.emulateMedia({ colorScheme });
      await customChrome(page);
      await boot(page, platform);
      await page.screenshot({ path: test.info().outputPath(`boot-${platform}-${colorScheme}.png`) });
      await dispatch(page, 'settings.open', { section: 'general' });
      await expect(page.getByTestId('view-header-title')).toHaveText('Settings');
      await page.getByTestId('settings-section').waitFor();
      await page.screenshot({ path: test.info().outputPath(`settings-${platform}-${colorScheme}.png`) });
    });
  }
}
