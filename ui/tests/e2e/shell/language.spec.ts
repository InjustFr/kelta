// Interface language (#344): the OS language by default, Settings → General → Language switches it
// without a reload, and `system` goes back to the OS language.
import { expect, test } from '@playwright/test';

import { boot, dispatch } from './helpers';

test.describe('interface language', () => {
  test.describe('on a German OS', () => {
    test.use({ locale: 'de-DE' });

    test('the interface follows the OS language', async ({ page }) => {
      await boot(page);
      await expect(page.locator('html')).toHaveAttribute('lang', 'de');
      await expect(page.getByTestId('app-header')).toContainText('Aufgabe finden');
      await expect(page.getByTestId('sidebar-settings')).toHaveAttribute('aria-label', 'Einstellungen');
    });
  });

  test('Settings → General switches the language at once, and back to the OS one', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await boot(page);
    await expect(page.getByTestId('app-header')).toContainText('Find work');

    await dispatch(page, 'settings.open', { section: 'general' });
    const language = page.locator('[data-testid="field"][data-path="app.language"]').getByRole('combobox');
    await language.selectOption('fr');

    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    await expect(page.getByTestId('app-header')).toContainText('Trouver une tâche');
    await expect(page.getByRole('navigation', { name: 'Sections des paramètres' })).toContainText('Général');

    await language.selectOption('de');
    await expect(page.getByTestId('app-header')).toContainText('Aufgabe finden');

    await language.selectOption('system');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByTestId('app-header')).toContainText('Find work');
    expect(errors).toEqual([]);
  });
});
