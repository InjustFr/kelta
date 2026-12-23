import { expect, test, type Page } from '@playwright/test';

import {
  boot,
  callsOf,
  dispatch,
  SESSIONS,
  linkPr,
  soloClaude,
  toShopPage,
  waitForAttached,
  unhost,
} from './helpers';

const sessionPage = (page: Page) => page.getByTestId('session-page');
const panes = (page: Page) => page.locator('[data-testid="workspace"] [data-testid="pane"]');
const focusedPane = (page: Page) => page.locator('[data-testid="pane"][data-focused="true"]');
const tabs = (page: Page) =>
  page.evaluate(() =>
    ['shop', 'billing', 'kelta-tools', 'home'].flatMap((p) =>
      window.__kelta!.stores.layout.get(p)!.tabs.map((t) => `${p}/${t.id}/${JSON.stringify(t.root)}`),
    ),
  );

test.use({ viewport: { width: 1440, height: 900 } });

test('a saved "Terminals" place opens on Home; every tab opens from its Home row and nothing is killed', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__keltaMockInit = (s) => {
      for (const l of Object.values(s.layouts)) l.active_tab = null;
    };
  });
  await boot(page, 'linux', { home: true });
  await expect(page.getByTestId('home-pane')).toBeVisible();
  await expect(page.getByTestId('sidebar')).toHaveCount(0);
  await page.evaluate(() =>
    Promise.all(['billing', 'kelta-tools', 'home'].map((p) => window.__kelta!.stores.layout.ensure(p))),
  );
  const before = await tabs(page);
  await toShopPage(page);
  await page.getByTestId('header-home').click();
  const ids = await page
    .getByTestId('home-row')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id!));
  const reached = new Set<string>();
  for (const id of ids) {
    await page.getByTestId('header-home').click();
    await page.locator(`[data-testid="home-row"][data-id="${id}"]`).click();
    await expect(sessionPage(page)).toBeVisible();
    reached.add(
      await page.evaluate(() => {
        const { projects, layout } = window.__kelta!.stores;
        const p = projects.activeId!;
        return `${p}/${layout.get(p)!.active_tab}`;
      }),
    );
  }
  expect([...reached].sort()).toEqual(
    expect.arrayContaining(['billing/billing-t1', 'kelta-tools/kt-t1', 'shop/shop-t1', 'shop/shop-t3']),
  );
  expect(await callsOf(page, 'session_kill')).toEqual([]);
  expect(await tabs(page)).toEqual(before);
});

test('the shop page gives the panes the room, and one pane brings the side columns back', async ({
  page,
}) => {
  await boot(page);
  const box = (await page.getByTestId('workspace').boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(1100);
  expect(box.height).toBeGreaterThanOrEqual(560);
  await expect(page.getByTestId('session-left')).toBeHidden();
  await page.locator(`[data-session-id="${SESSIONS.shopNvim}"]`).click();
  await page.keyboard.type('i');
  await expect
    .poll(async () => (await callsOf(page, 'session_write')).some((c) => c.args!.id === SESSIONS.shopNvim))
    .toBe(true);
  await linkPr(page);
  await soloClaude(page);
  await expect(panes(page)).toHaveCount(1);
  await expect(page.getByTestId('session-left')).toBeVisible();
});

test('review page: diff, T for the panes, Esc for the diff, Esc again for Home', async ({ page }) => {
  await boot(page, 'linux', { home: true });
  const id = '0199a6b2-0000-7000-8000-000000000008';
  await page.locator(`[data-testid="home-row"][data-id="${id}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
  await page.keyboard.press('t');
  await expect(focusedPane(page)).toBeVisible();
  await page.getByTestId('session-terminal').click();
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-pane')).toBeVisible();
  await expect(page.locator(`[data-testid="home-row"][data-id="${id}"]`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
});

test('Esc twice on a page ends on Home and stays there', async ({ page }) => {
  await boot(page, 'linux', { home: true });
  await page.locator(`[id="home-row-${SESSIONS.shopClaude}"]`).click();
  await sessionPage(page).focus();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-pane')).toBeVisible();
  await expect(sessionPage(page)).toHaveCount(0);
});

test('a shell row opens with the terminal focused; its exit goes Home', async ({ page }) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopShell}"]`).click();
  await expect(sessionPage(page)).toHaveAttribute('data-id', SESSIONS.shopShell);
  await expect(
    page.locator(`[data-testid="pane"][data-focused="true"] [data-session-id="${SESSIONS.shopShell}"]`),
  ).toBeVisible();
  await page.evaluate(async (id) => {
    const mock = window.__keltaMock!;
    mock.state.sessions = mock.state.sessions.filter((s) => s.id !== id);
    mock.emit({ type: 'session.removed', id });
  }, SESSIONS.shopShell);
  await page.evaluate(() =>
    window.__kelta!.stores.layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.filter((t) => t.id !== 'shop-t2'),
    })),
  );
  await expect(page.getByTestId('home-pane')).toBeVisible();
});

test('a Diagnostics page closes with Meta+W back to Home', async ({ page }) => {
  await boot(page, 'macos', { home: true });
  await page.evaluate(() =>
    window.__keltaMock!.emit({
      type: 'ui.open',
      project_id: 'shop',
      request: {
        content: { kind: 'diagnostics' },
        placement: 'new_tab',
        focus: true,
        tab_title: 'Diagnostics',
        work_item_id: null,
      },
    }),
  );
  await expect(page.getByTestId('diagnostics-summary')).toBeVisible();
  await expect(sessionPage(page)).toBeVisible();
  await page.keyboard.press('Meta+w');
  await expect(page.getByTestId('home-pane')).toBeVisible();
});

test('focus_project opens a page with or without a work item; ui.open without focus stays put', async ({
  page,
}) => {
  await boot(page, 'linux', { home: true });
  const ctl = (cmd: Record<string, unknown>) =>
    page.evaluate((c) => window.__keltaMock!.emit({ type: 'ctl.command', cmd: c as never }), cmd);
  await ctl({ cmd: 'focus_project', id: 'billing' });
  await expect(sessionPage(page)).toBeVisible();
  const item = await page.evaluate(() =>
    window.__keltaMock!.state.work.find((w) => w.project_id === 'shop' && w.session_ids.length)!,
  );
  await ctl({ cmd: 'focus_project', id: 'shop', work_item_id: item.id });
  await expect.poll(() => page.evaluate(() => window.__kelta!.stores.projects.activeId)).toBe('shop');
  await expect(sessionPage(page)).toHaveAttribute('data-id', new RegExp(`${item.session_ids[0]}|${item.id}`));
  const shown = await sessionPage(page).getAttribute('data-id');
  await page.evaluate(() =>
    window.__keltaMock!.emit({
      type: 'ui.open',
      project_id: 'billing',
      request: {
        content: { kind: 'diagnostics' },
        placement: 'new_tab',
        focus: false,
        tab_title: 'Diagnostics',
        work_item_id: null,
      },
    }),
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          Object.values(window.__kelta!.stores.layout.byProject)
            .flatMap((l) => l!.tabs)
            .filter((t) => JSON.stringify(t.root).includes('"diagnostics"')).length,
      ),
    )
    .toBe(2);
  await expect(sessionPage(page)).toHaveAttribute('data-id', shown!);
});

test('Move to new window from the column, then Move back here', async ({ page }) => {
  await boot(page);
  await unhost(page);
  await waitForAttached(page, 2);
  await page
    .locator(`[data-testid="sidebar-session"][data-id="${SESSIONS.shopClaude}"]`)
    .click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Move to new window' }).click();
  await expect(sessionPage(page)).toHaveAttribute('data-id', SESSIONS.shopClaude);
  await expect(page.getByRole('button', { name: 'Show window' })).toBeVisible();
  await page.getByRole('button', { name: 'Move back here' }).click();
  await expect(panes(page)).toHaveCount(2);
});

const REVIEW_ITEM = '0199a6b2-0000-7000-8000-000000000008';

async function openReviewPage(page: Page): Promise<void> {
  await boot(page, 'macos', { home: true });
  await page.locator(`[data-testid="home-row"][data-id="${REVIEW_ITEM}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
}

const openDiagnostics = (page: Page, placement: 'new_tab' | 'split_right') =>
  page.evaluate(
    (placement) =>
      window.__keltaMock!.emit({
        type: 'ui.open',
        project_id: window.__kelta!.stores.projects.activeId!,
        request: {
          content: { kind: 'diagnostics' },
          placement,
          focus: true,
          tab_title: 'Diagnostics',
          work_item_id: null,
        },
      }),
    placement,
  );

test('closing the palette or Settings leaves focus on the page, and Esc then leaves it', async ({ page }) => {
  await boot(page, 'macos', { home: true });
  await page.locator(`[id="home-row-${SESSIONS.shopClaude}"]`).click();
  await waitForAttached(page, 2);
  await expect(sessionPage(page)).toBeFocused();
  await page.keyboard.press('Meta+k');
  await expect(page.getByTestId('palette-input')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sessionPage(page)).toBeFocused();
  await page.keyboard.press('Meta+,');
  await expect(sessionPage(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sessionPage(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-pane')).toBeVisible();
  expect(await callsOf(page, 'session_write')).toEqual([]);
});

test('a Diagnostics page reached from its row takes focus, so Esc leaves it', async ({ page }) => {
  await boot(page, 'linux', { home: true });
  await page.locator('[id="home-row-tab:shop:shop-t3"]').click();
  await expect(page.getByTestId('diagnostics-summary')).toBeVisible();
  await expect(sessionPage(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-pane')).toBeVisible();
});

test('on a review page the work menu opens, an open with focus shows the panes, back returns to the diff', async ({
  page,
}) => {
  await openReviewPage(page);
  await dispatch(page, 'work.menu');
  await expect(page.getByRole('menu', { name: 'Work' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sessionPage(page)).toBeFocused();
  await page.getByTestId('header-home').click();
  await dispatch(page, 'nav.back');
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
  await openDiagnostics(page, 'split_right');
  await expect(page.getByTestId('diagnostics-summary')).toBeVisible();
});

test('a detached review page keeps its diff, and T shows the two window buttons', async ({ page }) => {
  await openReviewPage(page);
  await page.evaluate(() => {
    const { projects, layout } = window.__kelta!.stores;
    const id = projects.activeId!;
    layout.update(id, (l) => ({
      ...l,
      tabs: l.tabs.map((t) => (t.id === l.active_tab ? { ...t, detached: true } : t)),
    }));
  });
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
  await sessionPage(page).focus();
  await page.keyboard.press('t');
  await expect(page.getByRole('button', { name: 'Move back here' })).toBeVisible();
});
