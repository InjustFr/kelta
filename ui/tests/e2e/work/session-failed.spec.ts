// The failed landing (#671): the page of a failed run opens on why, the red station and the log; 1 retries, 2 opens the terminal.
import { expect, test, type Page } from '@playwright/test';

import { activeProject, boot, callsOf, dispatch, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const RUN = 'wf_f6a7b8c9';
const DROP = 'Control+Shift+Backspace';

async function openFailed(page: Page): Promise<void> {
  await boot(page);
  await page.evaluate((id) => {
    window.__keltaMock!.state.tails[id] = [
      'running 24 tests',
      'test cart::total ... ok',
      'test cart::tax ... ok',
      'test coupon::valid ... ok',
      'test coupon::expired ... FAILED',
      'test coupon::unknown ... FAILED',
      '',
      'failures:',
      "thread 'coupon::expired' panicked at src/coupon.rs:41:9:",
      'assertion failed: code.is_valid()',
      'test result: FAILED. 22 passed; 2 failed',
      'error: test failed, to rerun pass `--lib`',
    ].join('\n');
  }, SESSIONS.shopClaude);
  await dispatch(page, 'overview.open');
  await page.getByTestId('home-listbox').locator(`[data-id="${RUN}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
}

test('a failed run opens on the reason, the red station and the log', async ({ page }) => {
  await openFailed(page);
  await expect(page.getByTestId('session-status')).toHaveText('Failed');
  await expect(page.getByTestId('session-page').getByText('cargo nextest: 2 tests failed')).toHaveCount(1);
  await expect(page.getByTestId('failed-retry')).toContainText('Restart from Triage');
  await expect(page.getByTestId('key-footer')).toContainText('Restart from Triage');
  await expect(page.getByTestId('session-stop')).toHaveCount(0);
  await expect(page.getByTestId('failed-reason')).toHaveText('Code: cargo nextest: 2 tests failed');
  await expect(page.locator('[data-testid="strip-map"] li[data-state="failed"]')).toHaveText(/Code/);
  await expect(page.locator('[data-testid="strip-map"] .buffer')).toHaveCount(1);
  await expect(page.locator('[data-testid="failed-log"] li')).toHaveCount(12);
  await expect(page.locator('[data-testid="failed-log"] li.err').first()).toContainText('FAILED');
});

test('1 retries the run on its ticket', async ({ page }) => {
  await openFailed(page);
  await page.keyboard.press('1');
  await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
  expect((await callsOf(page, 'workflow_run'))[0]?.args).toMatchObject({
    ticket: { key: 'SHOP-151' },
    workflow: 'kelta-ticket-pass',
  });
  await expect(page.getByTestId('toasts')).toContainText('kelta-ticket-pass started on SHOP-151');
});

test('1 retries and the page follows the new run without going back to Home (#722)', async ({ page }) => {
  await openFailed(page);
  await page.keyboard.press('1');
  await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
  const id = await page.evaluate(() => window.__keltaMock!.state.sessions.at(-1)!.id);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
  await expect(page.getByTestId('global-host')).toBeVisible();
  await expect(page.getByTestId('view-header-title')).toContainText('Home › SHOP-151');
  await expect(page.getByTestId('failed-centre')).toHaveCount(0);
  await expect(page.getByTestId('session-status')).not.toContainText('Failed');
});

test('1 then Esc before the run starts leaves you on Home (#722)', async ({ page }) => {
  await openFailed(page);
  await page.evaluate(() => {
    const w = window as unknown as { releaseRun: () => void };
    w.releaseRun = window.__keltaMock!.holdNext('workflow_run') as () => void;
  });
  await page.keyboard.press('1');
  await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { releaseRun: () => void }).releaseRun());
  await expect(page.getByTestId('toasts')).toContainText('kelta-ticket-pass started on SHOP-151');
  await expect(page.getByTestId('session-page')).toHaveCount(0);
});

test('2 opens the terminal', async ({ page }) => {
  await openFailed(page);
  await page.keyboard.press('2');
  await expect.poll(() => activeProject(page)).toBe('shop');
  await expect(page.getByTestId('global-host')).toHaveCount(0);
  await expect(
    page.locator(
      '[data-testid="workspace"][data-project-id="shop"] [data-testid="pane"][data-focused="true"]',
    ),
  ).toHaveCount(1);
});

test('R, Esc, 1, Esc goes Home', async ({ page }) => {
  await openFailed(page);
  await page.keyboard.press('r');
  await expect(page.getByTestId('claude-reply')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('1');
  await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
  await expect(page.getByTestId('claude-reply')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
});

test('⌘⌫ drops a failed run from its page; U brings it back', async ({ page }) => {
  await openFailed(page);
  await expect(page.getByTestId('key-footer')).toContainText('Drop');
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('failed-centre').getByTestId('inline-confirm')).toHaveCount(1);
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  const run = page.getByTestId('home-listbox').locator(`[data-id="${RUN}"]`);
  await expect(run).toHaveCount(0);
  await expect(page.getByTestId('toasts')).toContainText('Dropped #138');
  await page.keyboard.press('u');
  await expect(run).toHaveCount(1);
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);
});

test('a failed Claude session lists 1 Retry, 2 Open terminal and ⌘⌫ Drop in its footer', async ({ page }) => {
  await boot(page);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'error', lifecycle: 'live' });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  }, SESSIONS.shopClaude);
  await dispatch(page, 'overview.open');
  await page.getByTestId('home-listbox').locator(`[data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-status')).toContainText('Failed');
  const footer = page.getByTestId('key-footer');
  await expect(footer).toContainText('Retry');
  await expect(footer).toContainText('Open terminal');
  await expect(footer).toContainText('Drop');
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('failed-centre').getByTestId('inline-confirm')).toHaveCount(1);
  await expect(page.getByTestId('inline-confirm')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inline-confirm')).toHaveCount(0);
  await expect(page.getByTestId('session-page')).toBeVisible();
});

test.describe('at 900x600', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test("1 from Claude's plan tab retries the run", async ({ page }) => {
    await openFailed(page);
    await page.getByRole('tab', { name: "Claude's plan" }).click();
    await page.keyboard.press('1');
    await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
  });
});
