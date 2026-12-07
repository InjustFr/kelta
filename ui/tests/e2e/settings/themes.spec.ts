// Settings › Terminal › Colours theme picker (#229, #586): picking a card recolours the terminal without a reload; the interface keeps its own tokens.
import { expect, test } from '@playwright/test';

import { boot, callsOf, dispatch } from '../shell/helpers';

test.use({ colorScheme: 'dark' });

test('picking Dracula in Terminal › Colours recolours the terminal, not the UI (#586)', async ({ page }) => {
  await boot(page);
  const css = (name: string) =>
    page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  const inline = (name: string) =>
    page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
  const ground = await css('--k-ground');
  await dispatch(page, 'settings.open', { section: 'terminal' });

  const dark = page.getByTestId('terminal-colours').getByRole('listbox', { name: /Dark theme/ });
  await expect(dark.getByRole('option')).toHaveCount(6);
  await expect(page.locator('[data-testid="field"][data-path="app.dark_theme"]')).toHaveCount(0);

  await dark.getByRole('option', { selected: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(dark.locator('[data-theme-id="solarized-dark"]')).toBeFocused();
  expect(await callsOf(page, 'settings_set')).toHaveLength(0);
  await page.keyboard.press('Enter');
  await expect(dark.locator('[data-theme-id="solarized-dark"]')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => inline('--k-term-bg')).toBe('#002b36');
  expect(await inline('--k-term-selection')).toBe('#073642');

  await dark.locator('[data-theme-id="dracula"]').click();
  await expect(dark.locator('[data-theme-id="dracula"]')).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => inline('--k-term-bg')).toBe('#282a36');
  expect(await css('--k-ground')).toBe(ground);
  expect(await inline('--k-well')).toBe('');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('settings-pane')).toHaveCount(0);
  await expect
    .poll(() =>
      page
        .getByTestId('terminal-pane')
        .first()
        .evaluate((e) => getComputedStyle(e).backgroundColor),
    )
    .toBe('rgb(40, 42, 54)');

  // The slots are global-only: other layers get a note instead of the picker.
  await dispatch(page, 'settings.open', { section: 'projects' });
  await page.locator('[data-project-id="shop"]').getByTestId('applies-to').click();
  await page.getByRole('menuitem', { name: /^Shop(?! ›)/ }).click();
  await page.locator('nav [data-section="terminal"]').click();
  await expect(page.getByTestId('theme-note')).toHaveText('Themes are chosen in global settings.');
  await expect(page.getByTestId('theme-picker')).toHaveCount(0);
});

for (const colorScheme of ['light', 'dark'] as const)
  test(`Settings › Terminal › Colours, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await boot(page, 'macos');
    await dispatch(page, 'settings.open', { section: 'terminal' });
    await page.getByTestId('terminal-colours').scrollIntoViewIfNeeded();
    await page.screenshot({ path: test.info().outputPath(`settings-terminal-colours-${colorScheme}.png`) });
  });

test('importing a VS Code theme adds its card, selects it and re-themes the window', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'settings.open', { section: 'terminal' });
  const theme = {
    name: 'Night Owl',
    type: 'dark',
    colors: { 'editor.background': '#011627', 'editor.foreground': '#d6deeb' },
  };
  await page.getByTestId('theme-import-input').setInputFiles({
    name: 'night-owl-color-theme.json',
    mimeType: 'application/json',
    buffer: Buffer.from(`// exported\n${JSON.stringify(theme)}`),
  });

  const card = page.getByRole('listbox', { name: /Dark theme/ }).locator('[data-theme-id="night-owl"]');
  await expect(card).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByText('Imported Night Owl (used in dark mode)')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue('--k-term-bg')))
    .toBe('#011627');
});

test('an imported theme with one flat surface keeps its steps and says what it raised', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'settings.open', { section: 'terminal' });
  const flat = '#212337';
  const theme = {
    name: 'Flat Moon',
    type: 'dark',
    colors: {
      'editor.background': flat,
      'editor.foreground': '#d8dbf3',
      'sideBar.background': flat,
      'tab.inactiveBackground': flat,
      'tab.inactiveForeground': '#5b5e75',
    },
  };
  await page.getByTestId('theme-import-input').setInputFiles({
    name: 'flat-moon-color-theme.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(theme)),
  });

  const card = page.getByRole('listbox', { name: /Dark theme/ }).locator('[data-theme-id="flat-moon"]');
  await expect(card).toHaveAttribute('aria-selected', 'true');
  await expect(card.getByTestId('theme-note')).toHaveText([
    'Surface steps derived from the background',
    'Subtle text raised to 4.5:1',
    'Strong border raised to 3:1',
  ]);
  const css = (name: string) =>
    page.evaluate((n) => document.documentElement.style.getPropertyValue(n), name);
  await expect.poll(() => css('--k-term-bg')).toBe(flat);
  expect(await css('--k-well')).toBe('');
});
