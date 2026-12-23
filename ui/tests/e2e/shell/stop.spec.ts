import { expect, test, type Page } from '@playwright/test';

import { SESSIONS, boot, callsOf, dispatch, selectRow, withTracker, unhost } from './helpers';

test.beforeEach(({ page }) => withTracker(page));
test.use({ viewport: { width: 1440, height: 900 } });

const confirm = (page: Page) => page.getByTestId('stop-confirm');
const stops = (page: Page) => callsOf(page, 'session_stop');

test('sidebar menu: Stop interrupts with no confirm and the tab shows no state word; Stop and close asks first', async ({
  page,
}) => {
  await boot(page);
  await unhost(page);
  const tab = page.locator('[data-testid="sidebar-session"][data-tab-id="shop-t1"]').first();
  const item = (name: RegExp) =>
    page.getByRole('menuitem').filter({ has: page.locator('.label', { hasText: name }) });
  await tab.click({ button: 'right' });
  await item(/^Stop$/).click();
  await expect
    .poll(async () => (await stops(page)).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude }]);
  await expect(confirm(page)).toHaveCount(0);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'running', stopped: false });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);

  await tab.click({ button: 'right' });
  await item(/^Stop and close$/).click();
  await expect(confirm(page)).toContainText('Rate-limit login');
  await page.keyboard.press('Escape');
  await expect(confirm(page)).toHaveCount(0);
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);

  await tab.click({ button: 'right' });
  await item(/^Stop and close$/).click();
  await page.getByRole('menu', { name: 'Stop and close' }).getByRole('menuitem').click();
  await expect
    .poll(async () => (await callsOf(page, 'session_kill')).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude, force: true }]);
});

test('Home row: ⌘. stops the selected session and Stopped shows; a second ⌘. within 3 s asks', async ({
  page,
}) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  const row = page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`);
  await selectRow(page, row);
  await expect(page.getByTestId('key-footer')).toContainText('Stop session');
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(async () => (await stops(page)).length).toBe(1);
  await expect(confirm(page)).toHaveCount(0);
  await expect(row).toHaveAttribute('data-state', 'finished');
  await expect(row).toContainText('Stopped');
  await expect(page.getByTestId('toasts')).toContainText(/Stopped “Rate-limit login/);
  await expect(page.getByTestId('key-footer')).not.toContainText('Stop session');

  await page.keyboard.press('Control+Shift+Period');
  await expect(confirm(page)).toBeVisible();
  expect(await stops(page)).toHaveLength(1);
  await expect(page.getByTestId('toasts').getByText(/^Stopped “/)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(confirm(page)).toHaveCount(0);
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);
});

test('Home: a second ⌘. right after the first asks to kill the same session, not the next row', async ({
  page,
}) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  await selectRow(page, page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`));
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(async () => (await stops(page)).length).toBe(1);
  await page.keyboard.press('Control+Shift+Period');
  await expect(confirm(page)).toBeVisible();
  await expect(confirm(page)).toContainText('Stop and close');
  expect(await stops(page)).toHaveLength(1);
});

test('Home: the default selection does not take the second ⌘. from the stopped row', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  await page.locator('[data-testid="home-headline"] [data-bucket="working"]').click();
  await expect(page.locator('[data-testid="home-lane"] [data-testid="home-row"]').first()).toHaveAttribute(
    'data-id',
    SESSIONS.shopClaude,
  );
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(async () => (await stops(page)).length).toBe(1);
  await page.keyboard.press('Control+Shift+Period');
  await expect(confirm(page)).toBeVisible();
  expect(await stops(page)).toHaveLength(1);
});

test('palette: Stop session stops the focused session', async ({ page }) => {
  await boot(page);
  await page.keyboard.press('Control+Shift+K');
  await page.getByTestId('palette').waitFor();
  await page.getByTestId('palette-input').fill('Stop session');
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => (await stops(page)).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude }]);
});

test('⌘. in a focused terminal reaches the program, not Stop', async ({ page }) => {
  await boot(page);
  await page.locator('[data-testid="pane"][data-focused="true"] .xterm-helper-textarea').focus();
  await page.keyboard.press('Control+Shift+Period');
  expect(await stops(page)).toHaveLength(0);
  await expect(confirm(page)).toHaveCount(0);
});

test('Home: a run whose session Kelta did not start cannot be stopped, and says why', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const runs = window.__keltaMock!.state.workflowRuns;
    runs.find((r) => r.run_id === 'wf_b2c3d4e5')!.session_uuid = 'f0000000-0000-4000-8000-0000000000ff';
  });
  await dispatch(page, 'overview.open');
  await selectRow(page, page.locator('[data-testid="home-row"][data-id="wf_b2c3d4e5"]'));
  await page.keyboard.press('Control+Shift+Period');
  await expect(page.getByText('This run belongs to a session Kelta did not start')).toBeVisible();
  expect(await stops(page)).toHaveLength(0);
  await selectRow(page, page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`));
  await page.keyboard.press('Control+Shift+Period');
  await expect
    .poll(async () => (await stops(page)).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude }]);
});

test('work session page: ⌘. stops its session, no confirm, the page reads as its Home row (#722)', async ({
  page,
}) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('Control+Shift+Period');
  await expect
    .poll(async () => (await stops(page)).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude }]);
  await expect(confirm(page)).toHaveCount(0);
  await expect(page.getByTestId('session-status')).toContainText('Working');
});
