// Command palette, project switcher, Next waiting (attention.next, Mod+J) and the jumplist across projects.
import { expect, test } from '@playwright/test';

import { activeProject, boot, callsOf, dispatch, SESSIONS, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

test.describe('palette', () => {
  test('jumps to a session of another project and focuses its pane', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    // A load, not an assertion: the palette chunk is lazy and takes seconds on a loaded machine (#485).
    await page.getByTestId('palette').waitFor();
    await page.getByTestId('palette-input').fill('billing claude');
    const first = page.getByTestId('palette-item').first();
    await expect(first).toContainText('claude');
    await expect(first).toContainText('Billing');
    await expect(first).toContainText('Needs input');
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect.poll(() => activeProject(page)).toBe('billing');
    const focused = page.locator('[data-testid="pane"][data-focused="true"]');
    await expect(focused).toHaveCount(1);
    await expect(focused.locator('[data-testid="terminal-pane"]')).toHaveAttribute(
      'data-session-id',
      SESSIONS.billingClaude,
    );
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
  });

  test('finds actions, projects, tools and settings sections', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    const input = page.getByTestId('palette-input');
    await input.fill('split right');
    await expect(page.getByTestId('palette-item').first()).toContainText('Split right');
    await expect(page.getByTestId('palette-item').first().locator('kbd').first()).toBeVisible();
    await input.fill('kelta tools');
    await expect(page.getByTestId('palette-item').first()).toContainText('Kelta tools');
    await input.fill('lazygit');
    await expect(page.getByTestId('palette-item').first()).toContainText('Open lazygit');
    await input.fill('settings keys');
    await expect(page.getByTestId('palette-item').first()).toContainText('Settings: Keys');
    await input.fill('zzzzqqq');
    await expect(page.getByTestId('palette-item')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toHaveCount(0);
  });

  test('finds pull requests and settings keys, then lists them under Recent (#420)', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    const input = page.getByTestId('palette-input');
    const first = page.getByTestId('palette-item').first();
    await input.fill('311');
    await expect(first).toContainText('acme/shop-api#311');
    await input.fill('!311');
    await expect(first).toContainText('acme/shop-api#311');
    await input.fill(',settings keys');
    await expect(first).toContainText('Settings: Keys');
    await input.fill('wip limit');
    await expect(first).toContainText('Work-in-progress limit');
    await expect(first).toContainText('3');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="field"][data-path="tickets.wip_limit"]')).toHaveAttribute(
      'data-revealed',
      '',
    );
    await expect(page.getByRole('searchbox', { name: 'Search settings' })).toHaveValue('');

    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+Shift+K');
    await expect(input).toHaveValue('');
    await expect(page.getByTestId('palette').locator('.group').first()).toHaveText('Recent');
    await expect(page.getByTestId('palette-item').filter({ hasText: 'Settings:' }).first()).toBeVisible();
  });

  test('turns a setting on in place with Undo, ⌘↵ opens it in Settings (#478)', async ({ page }) => {
    await boot(page);
    const palette = page.getByTestId('palette');
    const first = page.getByTestId('palette-item').first();
    const reopen = async (): Promise<void> => {
      await page.keyboard.press('Control+Shift+K');
      await page.getByTestId('palette-input').fill('copy text when you select');
    };
    await reopen();
    await expect(first).toContainText('Copy text when you select it');
    await expect(first).toHaveAttribute('aria-checked', 'false');
    await expect(palette.locator('.hints')).toContainText('Open in Settings');

    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect
      .poll(async () => (await callsOf(page, 'settings_set')).at(-1)?.args)
      .toMatchObject({ layer: 'global', path: 'terminal.copy_on_select', value: true });
    await expect(page.getByTestId('toasts')).toContainText('Copy text when you select it turned on');

    await reopen();
    await expect(first).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Escape');

    await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(async () => (await callsOf(page, 'settings_reset')).at(-1)?.args)
      .toMatchObject({ layer: 'global', path: 'terminal.copy_on_select' });

    await reopen();
    await expect(first).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('[data-testid="field"][data-path="terminal.copy_on_select"]')).toHaveAttribute(
      'data-revealed',
      '',
    );
    expect((await callsOf(page, 'settings_set')).length).toBe(1);
  });

  test('searches tickets through tracker_search', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('SHOP-1');
    await expect.poll(async () => (await callsOf(page, 'tracker_search')).length).toBeGreaterThan(0);
    const ticket = page.getByTestId('palette-item').filter({ hasText: 'SHOP-' }).first();
    await expect(ticket).toBeVisible();
    const call = (await callsOf(page, 'tracker_search'))[0]!;
    expect(call.args).toMatchObject({ scope: { kind: 'all' }, text: 'SHOP-1' });
  });

  test('runs an action from the palette and the typed query survives opening', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('new session');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('new-session')).toBeVisible();
  });

  test('project switcher opens and activates a project', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+P');
    // A load, not an assertion: the switcher chunk is lazy and takes seconds on a loaded machine (#485).
    await page.getByTestId('switcher').waitFor();
    await page.getByTestId('switcher-input').fill('kelta');
    await page.keyboard.press('Enter');
    await expect.poll(() => activeProject(page)).toBe('kelta-tools');
    await expect(page.locator('[data-testid="workspace"][data-project-id="kelta-tools"]')).toBeVisible();
  });

  test('Next waiting walks the jump queue across projects', async ({ page }) => {
    await boot(page);
    // First waiting row: Claude replied on the billing scratch item.
    // The terminal has focus and keeps Ctrl+J: the prefix reaches attention.next.
    await page.keyboard.press('Control+Shift+Space');
    await page.keyboard.type('u');
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(page.getByTestId('jump-hud')).toContainText(/^1\/\d+ · needs input · /);
    // Showing its tab marks the reply seen (#489): it leaves the queue, so the failed start now leads.
    await expect.poll(async () => (await callsOf(page, 'work_seen')).length).toBeGreaterThan(0);
    // Then the failed start in billing (error band).
    await dispatch(page, 'attention.next');
    await expect(page.getByTestId('jump-hud')).toContainText(/^1\/\d+ · error · /);
    const focused = page.locator('[data-testid="pane"][data-focused="true"]');
    const billingPane = await focused.getAttribute('data-pane-id');
    // Then SHOP-155 to review: its closed work tab is recreated around its Claude session.
    await dispatch(page, 'attention.next');
    await expect.poll(() => activeProject(page)).toBe('shop');
    await expect(page.getByTestId('view-header-title')).toContainText('SHOP-155');
    await dispatch(page, 'info.toggle');
    await expect(page.getByTestId('work-header')).toHaveAttribute('data-phase', 'to_review');
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
    // Back skips shop's old tab, passed through while the work tab was recreated.
    await dispatch(page, 'nav.back');
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(focused).toHaveAttribute('data-pane-id', billingPane!);
  });

  test('nav.back returns to the exact pane after Mod+J, kelta-ctl next and kelta-ctl focus-project', async ({
    page,
  }) => {
    await boot(page);
    const focused = page.locator('[data-testid="pane"][data-focused="true"] [data-testid="terminal-pane"]');
    // Focus nvim (not the default pane) so "exact pane" is tested.
    await page.locator(`[data-testid="terminal-pane"][data-session-id="${SESSIONS.shopNvim}"]`).click();
    await expect(focused).toHaveAttribute('data-session-id', SESSIONS.shopNvim);

    const ctl = (cmd: Record<string, unknown>) =>
      page.evaluate((c) => window.__keltaMock!.emit({ type: 'ctl.command', cmd: c as never }), cmd);
    const backToNvim = async () => {
      await expect.poll(() => activeProject(page)).toBe('shop');
      await expect(focused).toHaveAttribute('data-session-id', SESSIONS.shopNvim);
    };

    // The terminal has focus and keeps Ctrl+J: the prefix reaches attention.next.
    await page.keyboard.press('Control+Shift+Space');
    await page.keyboard.type('u');
    await expect.poll(() => activeProject(page)).toBe('billing');
    // Showing the replied item's tab clears its reply (#489) before the queue is walked again.
    await expect.poll(async () => (await callsOf(page, 'work_seen')).length).toBeGreaterThan(0);
    await dispatch(page, 'nav.back');
    await backToNvim();
    await dispatch(page, 'nav.forward');
    await expect.poll(() => activeProject(page)).toBe('billing');
    await dispatch(page, 'nav.back');
    await backToNvim();

    await ctl({ cmd: 'next' });
    await expect(page.getByTestId('jump-hud')).toContainText(/^1\//);
    await expect(focused).not.toHaveAttribute('data-session-id', SESSIONS.shopNvim);
    await ctl({ cmd: 'back' });
    await backToNvim();

    await ctl({ cmd: 'focus_project', id: 'billing' });
    await expect.poll(() => activeProject(page)).toBe('billing');
    await ctl({ cmd: 'back' });
    await backToNvim();
  });
});

test('Set up with Claude runs from the palette and opens the setup session in Home (#343)', async ({
  page,
}) => {
  await boot(page);
  await page.keyboard.press('Control+Shift+K');
  await page.getByTestId('palette-input').fill('set up with claude');
  await expect(page.getByTestId('palette-item').first()).toContainText('Set up with Claude');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await callsOf(page, 'claude_setup')).length).toBe(1);
  await expect.poll(() => activeProject(page)).toBe('home');
  await expect(page.getByTestId('view-header-title')).toContainText('Set up Kelta');
});
