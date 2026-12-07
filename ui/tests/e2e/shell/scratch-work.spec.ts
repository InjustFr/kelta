// Flow 3 on the IPC mock (FLOW §4.3): ⌘N, Where = New worktree, type the task, Enter → a work tab with Claude,
// opened from the log line; Link to ticket keeps the branch.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, dispatch, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const TASK = 'Fix the login flake\nIt fails on CI about once a day.';

async function startScratch(page: Page, lines: readonly string[]): Promise<void> {
  await page.keyboard.press('Meta+N');
  await expect(page.getByTestId('capture')).toBeVisible();
  await page.locator('#capture-where').selectOption('worktree');
  await page.locator('#capture-text').focus();
  for (const [i, line] of lines.entries()) {
    if (i > 0) await page.keyboard.press('Shift+Enter');
    await page.keyboard.type(line);
  }
  await page.keyboard.press('Enter');
}

async function newWorkItem(page: Page): Promise<void> {
  await startScratch(page, TASK.split('\n'));
  await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
  await page.getByTestId('capture-log-line').getByRole('button').click();
  await expect(page.getByTestId('capture')).toBeHidden();
  // The new tab's terminal takes the keyboard when it attaches (TerminalPane show().then): wait for it, or
  // a sheet opened next loses its keys to Claude on a loaded machine (#487). A load, not an assertion.
  await page
    .locator(
      '[data-testid="workspace"] [data-testid="pane"][data-focused="true"] [data-testid="terminal-pane"][data-attached="true"]',
    )
    .waitFor();
}

test.describe('scratch work items', () => {
  test('⌘N, New worktree, Enter starts a scratch work item; its log line opens the tab', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await boot(page, 'macos');
    await newWorkItem(page);

    const [plan] = await callsOf(page, 'work_plan');
    expect(plan?.args?.source).toMatchObject({ kind: 'branch', name: '', task: TASK });
    const active = page.locator('[data-testid="sidebar-tab"][aria-current="page"]');
    await expect(active).toContainText('wip Fix the login flake');
    await expect(page.getByTestId('view-header-title')).toContainText('wip');
    const claude = await page.evaluate(() => {
      const k = window.__kelta!.stores;
      const item = k.work.all.find((w) => w.branch === 'wip/fix-the-login-flake');
      return k.sessions.all.some((s) => s.work_item_id === item?.id && s.kind.type === 'claude');
    });
    expect(claude).toBe(true);

    // Same first line again: the backend refuses, capture stays open with the reason.
    await startScratch(page, ['Fix the login flake']);
    await expect(page.getByTestId('capture-error')).toContainText('has a work item');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('capture')).toBeHidden();
    expect(errors).toEqual([]);
  });

  test('Link to ticket turns the item into a ticket item and keeps the branch', async ({ page }) => {
    await boot(page, 'macos');
    await newWorkItem(page);
    await dispatch(page, 'work.link');
    await page.getByTestId('ticket-picker-input').fill('SHOP-151');
    await expect(page.getByTestId('ticket-picker-item').first()).toContainText('SHOP-151');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('link-ticket')).toBeVisible();
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('toasts')).toContainText('Linked SHOP-151');
    const [link] = await callsOf(page, 'work_link');
    expect(link?.args).toMatchObject({ ticket: { key: 'SHOP-151' }, apply_side_effects: true });
    await expect(page.getByTestId('view-header-title')).toContainText('SHOP-151');
    await dispatch(page, 'info.toggle');
    await expect(page.getByTestId('story-changes')).toContainText(/wip\/fix-the-login-flake/);
  });

  test('Create ticket files a prefilled ticket and links it', async ({ page }) => {
    await boot(page, 'macos');
    await newWorkItem(page);
    await dispatch(page, 'work.create_ticket');
    const sheet = page.getByTestId('create-ticket');
    await expect(sheet.getByLabel('Title')).toHaveValue('Fix the login flake');
    await page.getByTestId('create-ticket-submit').click();
    await expect(page.getByTestId('toasts')).toContainText('Created and linked SHOP-');
    const [create] = await callsOf(page, 'work_create_ticket');
    expect(create?.args).toMatchObject({ title: 'Fix the login flake', apply_side_effects: true });
    await expect(page.getByTestId('view-header-title')).toContainText('SHOP-');
  });
});
