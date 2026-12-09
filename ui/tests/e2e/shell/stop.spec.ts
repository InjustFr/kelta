// One Stop for sessions and runs (#654), on the IPC mock: Ctrl+C first (no confirm), a kill only after an inline confirm.
import { expect, test, type Page } from '@playwright/test';

import { SESSIONS, boot, callsOf, dispatch, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));
test.use({ viewport: { width: 1440, height: 900 } });

const confirm = (page: Page) => page.getByTestId('stop-confirm');
const stops = (page: Page) => callsOf(page, 'session_stop');

test('sidebar menu: Stop interrupts with no confirm and the tab reads Finished; Stop and close asks first', async ({
  page,
}) => {
  await boot(page);
  const tab = page.locator('[data-testid="sidebar-tab"][data-project-id="shop"]').first();
  const item = (name: RegExp) =>
    page.getByRole('menuitem').filter({ has: page.locator('.label', { hasText: name }) });
  await tab.click({ button: 'right' });
  await item(/^Stop$/).click();
  await expect
    .poll(async () => (await stops(page)).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude }]);
  await expect(confirm(page)).toHaveCount(0);
  await expect(tab).toHaveAttribute('data-state', 'finished');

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

test('Overview row: ⌘. stops the selected session and Stopped shows; a second ⌘. within 3 s asks', async ({
  page,
}) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  const row = page.locator(`[data-testid="overview-row"][data-id="${SESSIONS.shopClaude}"]`);
  await row.click();
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(async () => (await stops(page)).length).toBe(1);
  await expect(confirm(page)).toHaveCount(0);
  await expect(row).toHaveCount(0); // folded into the collapsed Finished group
  await page.locator('[data-testid="overview-group"][data-state="finished"]').click();
  await expect(row).toHaveAttribute('data-state', 'finished');
  await expect(row).toContainText('Stopped');

  await page.keyboard.press('Control+Shift+Period');
  await expect(confirm(page)).toBeVisible();
  expect(await stops(page)).toHaveLength(1);
  await page.keyboard.press('Escape');
  await expect(confirm(page)).toHaveCount(0);
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);
});

test('Overview row: a second ⌘. right after the first asks to kill the same session, not the next row', async ({
  page,
}) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  const row = page.locator(`[data-testid="overview-row"][data-id="${SESSIONS.shopClaude}"]`);
  await row.click();
  await page.keyboard.press('Control+Shift+Period');
  await expect(row).toHaveCount(0); // folded into the collapsed Finished group, Finished stays closed
  await page.keyboard.press('Control+Shift+Period');
  await expect(confirm(page)).toBeVisible();
  await expect(confirm(page)).toContainText('Stop and close');
  expect(await stops(page)).toHaveLength(1);
});

test('Overview: the default selection does not take the second ⌘. from the stopped row', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  await expect(page.getByTestId('overview-row').first()).toBeVisible();
  await expect(page.getByTestId('overview-pane')).toBeFocused(); // no click: the default row is selected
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

test('Workflows: a run whose session Kelta did not start shows Stop disabled with the reason', async ({
  page,
}) => {
  await boot(page);
  await page.evaluate(() => {
    window.__keltaMock!.state.workflowBoard.runs[1]!.session_uuid = 'f0000000-0000-4000-8000-0000000000ff';
  });
  await dispatch(page, 'workflows.open');
  await page.locator('[data-run="wf_b2c3d4e5"]').click();
  await expect(page.getByTestId('run-stop')).toBeDisabled();
  await expect(page.getByTestId('run-stop-reason')).toHaveText(
    'This run belongs to a session Kelta did not start',
  );
  await page.locator('[data-run="wf_a1b2c3d4"]').click();
  await page.getByTestId('run-stop').click();
  await expect
    .poll(async () => (await stops(page)).map((c) => c.args))
    .toEqual([{ id: SESSIONS.shopClaude }]);
});

// The work session page is #657: not landed yet.
test.skip('work session page: Stop', () => {});
