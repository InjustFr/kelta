import { expect, test, type Page } from '@playwright/test';

import { boot, dispatch, SESSIONS } from './helpers';

async function openPage(page: Page): Promise<void> {
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
}

const reload = async (page: Page): Promise<void> => {
  await page.reload();
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
};

test('a reload on a session page comes back to it, its terminal attached', async ({ page }) => {
  await boot(page);
  await openPage(page);
  await reload(page);

  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  await expect(page.getByTestId('home-row')).toHaveCount(0);
  await expect(page.getByTestId('session-centre').getByTestId('terminal-pane').first()).toHaveAttribute(
    'data-attached',
    'true',
  );
});

test('a reload gives the terminal of the page its focus back', async ({ page }) => {
  await boot(page);
  await openPage(page);
  await page.keyboard.press('t');
  await expect(page.locator('[data-testid="session-page"] .xterm-helper-textarea').first()).toBeFocused();
  await reload(page);

  await expect(page.locator('[data-testid="session-page"] .xterm-helper-textarea').first()).toBeFocused();
});

test('closing the page clears what a reload restores', async ({ page }) => {
  await boot(page);
  await openPage(page);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  await reload(page);

  await expect(page.getByTestId('session-page')).toHaveCount(0);
});
