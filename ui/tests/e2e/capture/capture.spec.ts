// Quick capture (DIRECTION §5.4, #578) on the IPC mock: ⌘N from anywhere, tasks in several projects, the log, keys only.
import { expect, test, type Page } from '@playwright/test';

import { activeProject, boot, callsOf } from '../shell/helpers';

const dialog = (page: Page) => page.getByTestId('capture');
const text = (page: Page) => page.locator('#capture-text');
const activeTestId = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);

async function submitTask(page: Page, project: string, where: string, task: string): Promise<void> {
  await page.locator('#capture-project').selectOption(project);
  await page.locator('#capture-where').selectOption(where);
  await text(page).focus();
  await page.keyboard.type(task);
  await page.keyboard.press('Enter');
  await expect(text(page)).toHaveValue('');
  await expect(text(page)).toBeFocused();
}

const projectName = (page: Page, id: string) =>
  page.evaluate((i) => window.__kelta!.stores.projects.byId(i)?.name ?? i, id);

test.describe('quick capture', () => {
  test.beforeEach(({ page }) => boot(page, 'macos'));

  test('⌘N opens it from Overview and Esc gives focus and view back', async ({ page }) => {
    await page.getByTestId('sidebar-overview').click();
    await page.getByTestId('overview-pane').waitFor();
    const before = await activeTestId(page);
    expect(before).not.toBeNull();
    await page.keyboard.press('Meta+N');
    await expect(dialog(page)).toBeVisible();
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    expect(await page.evaluate(() => window.__kelta!.stores.ui.view)).toBe('overview');
    expect(await activeTestId(page)).toBe(before);
  });

  test('⌘N from a session tab: Esc gives the keyboard back to the same pane', async ({ page }) => {
    const focused = page.locator('[data-testid="workspace"] [data-testid="pane"][data-focused="true"]');
    const paneId = await focused.getAttribute('data-pane-id');
    const project = await activeProject(page);
    await page.keyboard.press('Meta+N');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(focused).toHaveAttribute('data-pane-id', paneId ?? '');
    await expect
      .poll(() => page.evaluate(() => !!document.activeElement?.closest('[data-testid="pane"]')))
      .toBe(true);
    expect(await activeProject(page)).toBe(project);
  });

  test('icons: bot mode, folder-git-2 project, git-branch where, bot log lines', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    const tab = page.getByRole('tab', { name: 'Claude session' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab.locator('use[href="#i-bot"]')).toHaveCount(1);
    await expect(dialog(page).locator('use[href="#i-folder-git-2"]')).toHaveCount(1);
    await expect(dialog(page).locator('use[href="#i-git-branch"]')).toHaveCount(1);
    await text(page).focus();
    await page.keyboard.type('Fix the login flake');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    await expect(page.getByTestId('capture-log-line').locator('use[href="#i-bot"]')).toHaveCount(1);
  });

  test('three tasks in two projects make three calls and three log lines; the view does not move', async ({
    page,
  }) => {
    const project = await activeProject(page);
    expect(project).toBe('shop');
    const tab = () => page.evaluate(() => window.__kelta!.stores.layout.get('shop')?.active_tab);
    const tabBefore = await tab();
    const billing = await projectName(page, 'billing');
    await page.keyboard.press('Meta+N');
    await submitTask(page, 'shop', 'folder', 'Fix the login flake');
    await submitTask(page, 'billing', 'folder', 'Update invoice totals');
    await submitTask(page, 'billing', 'worktree', 'Refactor the tax module');

    const lines = page.getByTestId('capture-log-line');
    await expect(lines).toHaveCount(3);
    await expect(lines).toHaveText([
      'Started Claude in Shop',
      `Started Claude in ${billing}`,
      `Started Claude in ${billing}`,
    ]);
    const spawns = await callsOf(page, 'session_spawn_template');
    expect(spawns).toHaveLength(2);
    expect(spawns[0]?.args).toMatchObject({
      project_id: 'shop',
      template_id: 'claude',
      placement: 'background',
      ctx: { extra: { task: 'Fix the login flake' } },
    });
    expect(spawns[1]?.args).toMatchObject({
      project_id: 'billing',
      template_id: 'claude',
      placement: 'background',
      ctx: { extra: { task: 'Update invoice totals' } },
    });
    const starts = await callsOf(page, 'work_start');
    expect(starts).toHaveLength(1);
    expect((starts[0]?.args?.plan as { project_id: string }).project_id).toBe('billing');
    expect((await callsOf(page, 'work_plan'))[0]?.args?.source).toMatchObject({
      kind: 'branch',
      name: '',
      task: 'Refactor the tax module',
    });
    expect(await activeProject(page)).toBe('shop');
    expect(await tab()).toBe(tabBefore);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
  });

  test('three folder tasks get three tabs named from their tasks, Working, focus kept (#653)', async ({
    page,
  }) => {
    const tab = () => page.evaluate(() => window.__kelta!.stores.layout.get('shop')?.active_tab);
    const tabBefore = await tab();
    await page.keyboard.press('Meta+N');
    for (const task of [
      'Fix the login flake',
      'Rewrite the invoice totals so that rounding happens per line',
      'Bump deps',
    ])
      await submitTask(page, 'shop', 'folder', task);
    await expect(page.getByTestId('capture-log-line')).toHaveCount(3);
    for (const name of ['Fix the login flake', 'Rewrite the invoice totals so that', 'Bump deps']) {
      const row = page
        .locator('[data-testid="sidebar-tab"][data-project-id="shop"]')
        .filter({ hasText: name });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute('data-state', 'working');
    }
    expect(await tab()).toBe(tabBefore);
    await expect(page.getByTestId('sidebar-background')).toHaveCount(0);
  });

  test('New worktree in the project on screen keeps the active tab and the field focused', async ({
    page,
  }) => {
    const tab = () => page.evaluate(() => window.__kelta!.stores.layout.get('shop')?.active_tab);
    const tabBefore = await tab();
    await page.keyboard.press('Meta+N');
    await submitTask(page, 'shop', 'worktree', 'Refactor the tax module');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    expect(await callsOf(page, 'work_start')).toHaveLength(1);
    expect(await tab()).toBe(tabBefore);
    await expect(text(page)).toBeFocused();
    await page.keyboard.type('next');
    await expect(text(page)).toHaveValue('next');
  });

  test('a task typed while the first one starts is queued, not lost', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-where').selectOption('worktree');
    await text(page).focus();
    await page.keyboard.type('first');
    await page.keyboard.press('Enter');
    await page.keyboard.type('second');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(2);
    await expect(text(page)).toHaveValue('');
    expect(await callsOf(page, 'work_start')).toHaveLength(2);
  });

  test('keyboard only: mode, project, where, text; @ jumps to the project; Shift+Enter adds a line', async ({
    page,
  }) => {
    await page.keyboard.press('Meta+N');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('tab', { name: 'Claude session' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#capture-project')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#capture-where')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(text(page)).toBeFocused();
    await page.keyboard.type('@');
    await expect(page.locator('#capture-project')).toBeFocused();
    await expect(text(page)).toHaveValue('');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(text(page)).toBeFocused();
    await page.keyboard.type('a');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('b');
    await expect(text(page)).toHaveValue('a\nb');
    expect(await callsOf(page, 'session_spawn_template')).toHaveLength(0);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    const [spawn] = await callsOf(page, 'session_spawn_template');
    expect(spawn?.args).toMatchObject({ ctx: { extra: { task: 'a\nb' } } });
    await page.keyboard.press('Escape');
  });

  test('a failed start still reports its task in a toast after Esc', async ({ page }) => {
    await page.evaluate(() =>
      window.__keltaMock!.failAlways('session_spawn_template', { code: 'network', message: 'no claude' }),
    );
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-where').selectOption('folder');
    await text(page).focus();
    await page.keyboard.type('one');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByText(/Could not start Claude in .*: one: no claude/)).toBeVisible();
  });

  test('the mode shortcuts follow the physical digit keys (AZERTY types & and é)', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    const press = (key: string, code: string) =>
      page.evaluate(
        ([key, code]) =>
          window.dispatchEvent(new KeyboardEvent('keydown', { key, code, metaKey: true, bubbles: true })),
        [key, code],
      );
    await press('é', 'Digit2');
    await expect(page.getByRole('tab', { name: 'Ticket' })).toHaveAttribute('aria-selected', 'true');
    await press('&', 'Digit1');
    await expect(page.getByRole('tab', { name: 'Claude session' })).toHaveAttribute('aria-selected', 'true');
  });

  test('five tickets in a row with Then = kelta-ticket-pass: five files, five runs, five pairs of log lines', async ({
    page,
  }) => {
    await page.keyboard.press('Meta+N');
    await page.keyboard.press('Meta+2');
    const tab = page.getByRole('tab', { name: 'Ticket' });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect(tab.locator('use[href="#i-ticket"]')).toHaveCount(1);
    await page.locator('#capture-project').selectOption('shop');
    await page.locator('#capture-then').selectOption('kelta-ticket-pass');
    for (let n = 1; n <= 5; n++) {
      await text(page).focus();
      await page.keyboard.type(`Ticket ${n}`);
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type(`details ${n}`);
      await page.keyboard.press('Enter');
      await expect(text(page)).toHaveValue('');
    }
    const lines = page.getByTestId('capture-log-line');
    await expect(lines).toHaveCount(10);
    const files = await callsOf(page, 'tracker_create');
    expect(files).toHaveLength(5);
    expect(files[0]?.args).toMatchObject({ project_id: 'shop', title: 'Ticket 1', body_md: 'details 1' });
    const runs = await callsOf(page, 'workflow_run');
    expect(runs).toHaveLength(5);
    expect(
      runs.every((r) => {
        const a = r.args as { workflow?: string; project_id?: string } | undefined;
        return a?.workflow === 'kelta-ticket-pass' && a.project_id === 'shop';
      }),
    ).toBe(true);
    for (let i = 0; i < 5; i++) {
      await expect(lines.nth(2 * i)).toHaveText(/^\s*Filed SHOP-\d+ in Shop$/);
      await expect(lines.nth(2 * i + 1)).toHaveText(/^\s*Started kelta-ticket-pass on SHOP-\d+$/);
    }
    await expect(lines.locator('use[href="#i-ticket"]')).toHaveCount(5);
    await expect(lines.locator('use[href="#i-workflow"]')).toHaveCount(5);
    // The last mode is remembered.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Meta+N');
    await expect(page.getByRole('tab', { name: 'Ticket' })).toHaveAttribute('aria-selected', 'true');
  });

  test('a project without a tracker disables Ticket with the reason', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-project').selectOption('home');
    const reason = 'Home has no tracker. Add one in Settings › Projects.';
    const tab = page.getByRole('tab', { name: 'Ticket' });
    await expect(tab).toBeDisabled();
    await expect(tab).toHaveAttribute('title', reason);
    // ⌘2 does not select the disabled mode.
    await page.keyboard.press('Meta+2');
    await expect(page.getByRole('tab', { name: 'Claude session' })).toHaveAttribute('aria-selected', 'true');
    // A remembered Ticket mode on a project that lost its tracker shows the reason and files nothing.
    await page.locator('#capture-project').selectOption({ index: 0 });
    await page.keyboard.press('Meta+2');
    await page.locator('#capture-project').selectOption('home');
    await expect(page.getByTestId('capture-no-tracker')).toHaveText(reason);
    await text(page).focus();
    await page.keyboard.type('x');
    await page.keyboard.press('Enter');
    await expect(text(page)).toHaveValue('x');
    expect(await callsOf(page, 'tracker_create')).toHaveLength(0);
  });

  test('⌘⇧N no longer opens the New work item sheet', async ({ page }) => {
    await page.keyboard.press('Meta+Shift+N');
    await expect(page.getByRole('dialog', { name: 'New work item' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.sheets.length)).toBe(0);
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.overlay)).toBeNull();
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

    test(`screenshots ${colorScheme}, empty, with a three-line log and in Ticket mode`, async ({ page }) => {
      await boot(page, 'macos');
      await page.keyboard.press('Meta+N');
      await expect(dialog(page)).toBeVisible();
      const shot = async (name: string): Promise<void> => {
        const path = test.info().outputPath(`${name}.png`);
        await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
        await test.info().attach(name, { path, contentType: 'image/png' });
      };
      await shot(`capture-${colorScheme}-empty`);
      await submitTask(page, 'shop', 'folder', 'Fix the login flake');
      await submitTask(page, 'billing', 'folder', 'Update invoice totals');
      await submitTask(page, 'billing', 'worktree', 'Refactor the tax module');
      await expect(page.getByTestId('capture-log-line')).toHaveCount(3);
      await shot(`capture-${colorScheme}-log`);
      await page.keyboard.press('Meta+2');
      await page.locator('#capture-project').selectOption('shop');
      await page.locator('#capture-then').selectOption('kelta-ticket-pass');
      await text(page).focus();
      await page.keyboard.type('Add dark mode');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('Follow the system theme');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('capture-log-line')).toHaveCount(5);
      await shot(`capture-${colorScheme}-ticket-log`);
    });
  });
}
