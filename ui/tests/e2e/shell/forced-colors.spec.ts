// Forced colors (#850): selection, focus and target markers stay drawn without box-shadows.
import { expect, test, type Locator, type Page } from '@playwright/test';

import { boot, dispatch, SESSIONS, threeAttempts } from './helpers';

test.use({ viewport: { width: 1440, height: 900 }, forcedColors: 'active' });

const REVIEW = '0199a6b2-0000-7000-8000-000000000008';

const before = (l: Locator, prop: string) =>
  l.evaluate((e, p) => getComputedStyle(e, '::before').getPropertyValue(p), prop);

test('Home: the selected row and the focused listbox keep an outline, the needs-you target its bar (#850)', async ({
  page,
}) => {
  await boot(page, 'macos');
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude')) {
      Object.assign(s, { status: 'working', attention: 'none', exit_code: null });
      if (s.claude) s.claude.question = null;
      if (s.id === id) {
        Object.assign(s, { status: 'needs_input', attention: 'needs_input' });
        if (s.claude) s.claude.question = { question: 'First?', options: ['Alpha', 'Beta'], body_html: null };
      }
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  }, SESSIONS.shopClaude);
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('decision-panel')).toBeVisible();
  const listbox = page.getByTestId('home-listbox');
  const target = page.locator('[data-testid="home-row"][data-target]');
  await expect(target).toHaveCount(1);
  await page.keyboard.press('Meta+0');
  await expect(listbox).toBeFocused();
  await page.keyboard.press('j');
  await page.keyboard.press('k');

  await expect(listbox).toHaveCSS('outline-style', 'solid');
  await expect(listbox).toHaveCSS('outline-width', '2px');
  await expect(page.locator('[data-testid="home-row"][aria-selected="true"]')).toHaveCSS(
    'outline-style',
    'solid',
  );
  expect(await before(target, 'border-left-style')).toBe('solid');
  expect(await before(target, 'border-left-width')).toBe('3px');

  const plain = page.locator('[data-testid="home-row"][aria-selected="false"]:not([data-target])').first();
  await expect(plain).toHaveCSS('outline-style', 'none');
  expect(await before(plain, 'border-left-style')).toBe('none');
  await expect(page.getByTestId('home-pane')).toHaveCSS('outline-style', 'none');
});

test('Compare: the selected attempt keeps its outline, the focused column a wider left border (#850)', async ({
  page,
}) => {
  await boot(page, 'macos');
  const attempts = page.getByTestId('compare-attempt');
  await threeAttempts(page);
  await expect(page.getByTestId('decision-panel')).toHaveAttribute('data-kind', 'keep');
  await page.waitForTimeout(300);
  await page.keyboard.press('1');
  await expect(page.getByTestId('compare')).toBeVisible();
  await expect(attempts).toHaveCount(3);
  await page.keyboard.press('2');
  await expect(attempts.nth(1)).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(attempts.nth(2)).toHaveClass(/\bfocus\b/);

  await expect(attempts.nth(1)).toHaveCSS('outline-style', 'solid');
  await expect(attempts.nth(2)).toHaveCSS('border-left-width', '3px');
  await expect(attempts.nth(0)).toHaveCSS('outline-style', 'none');
  await expect(attempts.nth(0)).toHaveCSS('border-left-width', '1px');
});

test('Review: the diff cursor line keeps an outline (#850)', async ({ page }: { page: Page }) => {
  await boot(page);
  await page.evaluate((id) => {
    const s = window.__keltaMock!.state.sessions.find((x) => x.id === id);
    if (s) Object.assign(s, { status: 'done', attention: 'done' });
  }, REVIEW);
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await expect(page.getByTestId('diff-row').first()).toBeVisible();

  await expect(page.locator('[data-testid="diff-row"][data-focused]')).toHaveCSS('outline-style', 'solid');
  await expect(page.locator('[data-testid="diff-row"]:not([data-focused])').first()).toHaveCSS(
    'outline-style',
    'none',
  );
});

test('Palette: the focused search field keeps an outline (#850)', async ({ page }) => {
  await boot(page, 'macos');
  await page.keyboard.press('Meta+k');
  await page.getByTestId('palette').waitFor();
  const input = page.getByTestId('palette-input');
  await expect(input).toBeFocused();
  await expect(input.locator('xpath=..')).toHaveCSS('outline-style', 'solid');
});

test('Settings: a select keeps its border without the native look (#878)', async ({ page }) => {
  await boot(page, 'macos');
  await dispatch(page, 'settings.open', { key: 'terminal.bell' });
  const select = page.locator('[data-testid="field"][data-path="terminal.bell"] select');
  await expect(select).toBeVisible();
  await expect(select).toHaveCSS('border-top-style', 'solid');
  await expect(select).toHaveCSS('border-top-width', '1px');
});
