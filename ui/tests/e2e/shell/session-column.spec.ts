import { expect, test, type Page } from '@playwright/test';

import { boot, contrast, cssColor, dispatch, SESSIONS, soloClaude, toShopPage } from './helpers';

const homeIds = (page: Page) =>
  page.getByTestId('home-row').evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));

async function openHome(page: Page, id: string): Promise<void> {
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${id}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
}

const column = (page: Page) => page.getByTestId('sidebar');
const rows = (page: Page) => page.getByTestId('sidebar-session');
const current = (page: Page) => page.locator('[data-testid="sidebar-session"][aria-current="page"]');
const widthOf = async (page: Page, id: string): Promise<number> =>
  Math.round((await page.getByTestId(id).boundingBox())!.width);

test.describe('the column beside a page at 1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('opening a Home row shows the column with that row current; another row switches in place', async ({
    page,
  }) => {
    await boot(page);
    await openHome(page, SESSIONS.shopClaude);
    await expect(column(page)).toBeVisible();
    await expect(current(page)).toHaveAttribute('data-id', SESSIONS.shopClaude);

    await rows(page)
      .and(page.locator(':not([aria-current]):not([data-nested])'))
      .filter({ hasNot: page.getByTestId('sidebar-session-kind') })
      .first()
      .click();
    const next = (await current(page).getAttribute('data-id'))!;
    expect(next).not.toBe(SESSIONS.shopClaude);
    await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', next);
    await expect(column(page)).toBeVisible();
    await expect(page.getByTestId('session-page')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-listbox')).toHaveAttribute(
      'aria-activedescendant',
      `home-row-${next}`,
    );
  });

  test("the column's rows are Home's open rows in Home's order, terminals included", async ({ page }) => {
    await boot(page);
    await dispatch(page, 'overview.open');
    await expect(page.getByTestId('home-row').first()).toBeVisible();
    const home = await homeIds(page);
    await openHome(page, SESSIONS.shopClaude);
    const ids = await rows(page).evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
    expect(ids.length).toBeGreaterThan(4);
    expect(home.filter((id) => ids.includes(id))).toEqual(ids);
    await expect(column(page)).toHaveAttribute('aria-label', 'Sessions');
  });

  test('absent on the Home list and in Settings', async ({ page }) => {
    await boot(page);
    await expect(page.getByTestId('sidebar-session')).toHaveCount(14);
    await dispatch(page, 'overview.open');
    await expect(column(page)).toHaveCount(0);
    await dispatch(page, 'settings.open', { section: 'general' });
    await expect(column(page)).toHaveCount(0);
  });

  test('a working plain session keeps a 1100px page and a 624px centre; the aside sits under it', async ({
    page,
  }) => {
    await boot(page);
    await soloClaude(page);
    await openHome(page, SESSIONS.shopClaude);
    expect(await widthOf(page, 'session-page')).toBeGreaterThanOrEqual(1100);
    expect(await widthOf(page, 'session-centre')).toBeGreaterThanOrEqual(624);
    const centre = (await page.getByTestId('session-centre').boundingBox())!;
    const aside = (await page.getByTestId('session-aside').boundingBox())!;
    expect(aside.y).toBeGreaterThanOrEqual(centre.y + centre.height - 1);
  });

  test('hiding the column brings the three columns back; it stays hidden after a reload', async ({
    page,
  }) => {
    await boot(page);
    await soloClaude(page);
    await openHome(page, SESSIONS.shopClaude);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect(column(page)).toHaveCount(0);
    const centre = (await page.getByTestId('session-centre').boundingBox())!;
    const aside = (await page.getByTestId('session-aside').boundingBox())!;
    expect(aside.x).toBeGreaterThanOrEqual(centre.x + centre.width - 1);
    await page.reload();
    await expect(column(page)).toHaveCount(0);
    await toShopPage(page);
    await expect(page.getByTestId('workspace')).toBeVisible();
    await expect(column(page)).toHaveCount(0);
    await page.keyboard.press('Control+Shift+B');
    await expect(page.getByTestId('sidebar-session')).toHaveCount(14);
  });

  test('dragged to its 360px maximum the column never takes the page under 1100px', async ({ page }) => {
    await boot(page);
    await openHome(page, SESSIONS.shopClaude);
    const edge = page.getByTestId('sidebar-edge');
    await edge.focus();
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect(column(page)).toBeVisible();
    expect(await widthOf(page, 'session-page')).toBeGreaterThanOrEqual(1100);
  });

  test('keyboard only: Shift+Tab reaches the column, arrows move, Enter opens with focus on the page', async ({
    page,
  }) => {
    await boot(page);
    await openHome(page, SESSIONS.shopClaude);
    await page.getByTestId('session-page').focus();
    for (let i = 0; i < 4 && (await column(page).locator(':focus').count()) === 0; i += 1)
      await page.keyboard.press('Shift+Tab');
    await expect(column(page).locator(':focus')).toHaveCount(1);
    const at = await rows(page).evaluateAll((l) =>
      l.findIndex((_, i) => {
        const next = l[i + 1];
        return (
          !!next &&
          !next.hasAttribute('data-nested') &&
          !next.querySelector('[data-testid="sidebar-session-kind"]')
        );
      }),
    );
    await rows(page).nth(at).focus();
    await page.keyboard.press('ArrowDown');
    const target = (await page.evaluate(() => (document.activeElement as HTMLElement).dataset.id))!;
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', target);
    await expect(page.getByTestId('session-page')).toBeFocused();
  });
});

test.describe('the column under 1300px', () => {
  test.use({ viewport: { width: 1200, height: 800 } });

  test('it is hidden; the toggle opens it over the page, Esc closes it; widening shows it beside the page', async ({
    page,
  }) => {
    await boot(page);
    await openHome(page, SESSIONS.shopClaude);
    await expect(column(page)).toHaveCount(0);
    const before = (await page.getByTestId('session-page').boundingBox())!;

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect(column(page)).toBeVisible();
    await expect(current(page)).toBeFocused();
    expect(await page.getByTestId('session-page').boundingBox()).toEqual(before);

    await page.keyboard.press('Escape');
    await expect(column(page)).toHaveCount(0);
    await expect(page.getByTestId('session-page')).toBeFocused();

    await page.keyboard.press('Control+Shift+B');
    await expect(current(page)).toBeFocused();
    await page.keyboard.press('Control+Shift+B');
    await expect(column(page)).toHaveCount(0);
    await expect(page.getByTestId('session-page')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-listbox')).toBeVisible();
    await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`).click();
    await page.keyboard.press('Enter');

    await page.keyboard.press('Control+Shift+B');
    await page.locator('[data-testid="sidebar-session"]:not([aria-current])').first().click();
    await expect(column(page)).toHaveCount(0);

    await page.setViewportSize({ width: 1440, height: 800 });
    await expect(column(page)).toBeVisible();
  });
});

for (const [locale, colorScheme] of [
  ['en-US', 'light'],
  ['de-DE', 'dark'],
  ['fr-FR', 'light'],
] as const) {
  test.describe(`${locale} ${colorScheme}`, () => {
    test.use({ locale, colorScheme, viewport: { width: 1440, height: 900 } });

    test('the column text meets 4.5:1 and a row at 200px keeps 6ch of title', async ({ page }) => {
      await boot(page);
      await openHome(page, SESSIONS.shopClaude);
      const sign = await cssColor(page, 'var(--k-sign)');
      for (const ink of [
        'var(--k-sign-ink)',
        'var(--k-sign-ink-2)',
        'var(--k-sign-needs)',
        'var(--k-sign-failed)',
      ])
        expect(await contrast(page, await cssColor(page, ink), sign)).toBeGreaterThanOrEqual(4.5);
      await rows(page).first().click({ button: 'right' });
      const menu = page.getByRole('menu');
      const bg = await menu.evaluate((e) => getComputedStyle(e).backgroundColor);
      const ink = await menu
        .getByRole('menuitem')
        .first()
        .evaluate((e) => getComputedStyle(e).color);
      expect(await contrast(page, ink, bg)).toBeGreaterThanOrEqual(4.5);
      await page.keyboard.press('Escape');
      await page.getByTestId('sidebar-edge').focus();
      for (let i = 0; i < 6; i += 1) await page.keyboard.press('Shift+ArrowLeft');
      expect(Math.round((await column(page).boundingBox())!.width)).toBe(200);
      const narrow = await page
        .locator('[data-testid="sidebar-session"] .name')
        .evaluateAll((n) => n.filter((e) => e.clientWidth < 6 * 7).length);
      expect(narrow).toBe(0);
    });
  });
}
