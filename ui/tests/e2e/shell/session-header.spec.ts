// The session tab header and the quiet pane labels (#576, DIRECTION §5.2): one header per tab, a 24px label
// row per pane only when the tab has two or more, no pane buttons: the actions live in the right-click menu.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, cssColor, SESSIONS, waitForAttached } from './helpers';

const panes = (page: Page) => page.locator('[data-testid="workspace"] [data-testid="pane"]');
const labels = (page: Page) => panes(page).getByTestId('pane-header');

/** Gives the shop Claude session a usage snapshot, as the statusline would. */
async function setUsage(page: Page, context_pct: number, cost_usd: number): Promise<void> {
  await page.evaluate(
    ([id, pct, cost]) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      const usage = {
        context_pct: pct as number,
        cost_usd: cost as number,
        lines_added: 0,
        lines_removed: 0,
        unsaved_usd: 0,
        five_hour: null,
        seven_day: null,
      };
      mock.emit({ type: 'session.updated', session: { ...s, claude: { ...s.claude!, usage } } });
    },
    [SESSIONS.shopClaude, context_pct, cost_usd] as const,
  );
}

test('a Claude + nvim tab: one header with state, title, project, branch, ctx · cost and Info (⌘I); two 24px label rows without buttons', async ({
  page,
}) => {
  await boot(page, 'macos');
  await setUsage(page, 43, 1.2);
  const header = page.getByTestId('view-header');
  await expect(header).toHaveCount(1);
  await expect(header.locator('[data-state]')).toHaveCount(1);
  await expect(header.locator('.k-state .word')).toBeVisible();
  await expect(page.getByTestId('view-header-title')).toContainText('SHOP-142');
  await expect(page.getByTestId('view-header-project')).toHaveText('Shop');
  await expect(page.getByTestId('view-header-branch')).toHaveText('feat/SHOP-142-rate-limit-login');
  await expect(page.getByTestId('view-header-usage')).toHaveText('ctx 43% · $1.20');
  const info = header.getByRole('button', { name: 'Info' });
  await expect(info).toHaveAttribute('title', 'Info (⌘I)');

  await expect(labels(page)).toHaveCount(2);
  for (const label of await labels(page).all()) {
    expect((await label.boundingBox())!.height).toBe(24);
    await expect(label.locator('button, [role="button"]')).toHaveCount(0);
    expect(await label.locator('.k-icon').count()).toBeGreaterThanOrEqual(1);
    await expect(label.getByTestId('pane-title')).toBeVisible();
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`an asking pane label has the needs tint and no side stripe, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await boot(page, 'macos');
    await page.evaluate((id) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      mock.emit({ type: 'session.updated', session: { ...s, attention: 'needs_input' } });
    }, SESSIONS.shopClaude);
    const asking = page.locator('[data-testid="pane-header"].asks');
    await expect(asking).toHaveCount(1);
    await expect(asking).toHaveCSS('background-color', await cssColor(page, 'var(--k-state-needs-tint)'));
    // only the 1px bottom rule (and the focused top line) remain: no 3px inset stripe
    expect(await asking.evaluate((el) => getComputedStyle(el).boxShadow)).not.toContain('3px');
    await page.screenshot({ path: test.info().outputPath(`pane-asks-${colorScheme}.png`) });
  });
}

test('ctx above 85% reads in strong ink, never amber (#782)', async ({ page }) => {
  await boot(page);
  await setUsage(page, 90, 1.2);
  const hot = page.getByTestId('view-header').locator('.usage .hot');
  await expect(hot).toContainText('ctx 90%');
  await expect(hot).toHaveCSS('color', await cssColor(page, 'var(--ink-1)'));
  await expect(hot).toHaveCSS('font-weight', '600');
});

test('right-click on a label row offers the pane actions; ⌘W still closes with the confirm', async ({
  page,
}) => {
  await boot(page, 'macos');
  await labels(page).first().click({ button: 'right' });
  const menu = page.getByRole('menu', { name: 'Pane actions' });
  expect(await menu.locator('[role="menuitem"] .label').allTextContents()).toEqual(
    expect.arrayContaining([
      'Close',
      'Zoom',
      'Split right',
      'Split down',
      'Move to new window',
      'Restart',
      'Rename',
    ]),
  );
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  await labels(page).first().click({ button: 'right' });
  await page
    .getByRole('menuitem')
    .filter({ has: page.locator('.label', { hasText: /^Restart$/ }) })
    .click();
  // A live session asks first: the restart kills the process.
  await page.getByTestId('confirm-restart').click();
  await expect.poll(async () => (await callsOf(page, 'session_restart')).length).toBe(1);

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Meta+w');
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.getByTestId('confirm-background').click();
  await expect(panes(page)).toHaveCount(1);
  await expect(labels(page)).toHaveCount(0);
});

test('a single-pane shell tab has no label row', async ({ page }) => {
  await boot(page);
  await page.locator('[data-testid="sidebar-tab"][data-tab-id="home-t1"]').click();
  await waitForAttached(page, 1);
  await expect(panes(page)).toHaveCount(1);
  await expect(labels(page)).toHaveCount(0);
  const header = page.getByTestId('view-header');
  await expect(header.getByRole('button', { name: 'Info' })).toHaveCount(0);
  await expect(header.locator('[data-state]')).toHaveCount(0);
});

// No audit script is committed (epic #570 §0): this counts what a person can act on in the window.
// Project captions are fold buttons, project rows are list rows and the terminal's helper textarea is not a
// control: none counts.
test('audit: the Claude + nvim tab has at most 8 visible controls', async ({ page }) => {
  await boot(page);
  const n = await page.evaluate(
    () =>
      [
        ...document.querySelectorAll(
          ['sidebar', 'view-header', 'workspace']
            .map(
              (id) =>
                `[data-testid="${id}"] :is(button,input,select,textarea,a[href],[role="tab"],[role="button"],[role="menuitem"])`,
            )
            .join(','),
        ),
      ].filter(
        (e) =>
          !e.closest('[data-testid="sidebar-list"]') &&
          !e.closest('.xterm') &&
          (e as HTMLElement).checkVisibility(),
      ).length,
  );
  expect(n).toBeLessThanOrEqual(8);
});

// Screenshots for the PR: CHROME_SHOTS=1 pnpm exec playwright test session-header.spec.ts -g shots
for (const colorScheme of ['light', 'dark'] as const) {
  test(`shots: Claude + nvim tab and a single shell tab, ${colorScheme}`, async ({ page }) => {
    test.skip(!process.env.CHROME_SHOTS, 'set CHROME_SHOTS=1 to capture the screenshots');
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme });
    await boot(page, 'macos');
    await setUsage(page, 43, 1.2);
    await expect(page.getByTestId('view-header-usage')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`session-claude-nvim-${colorScheme}.png`) });
    await page.locator('[data-testid="sidebar-tab"][data-tab-id="home-t1"]').click();
    await waitForAttached(page, 1);
    await page.screenshot({ path: test.info().outputPath(`session-shell-${colorScheme}.png`) });
  });
}
