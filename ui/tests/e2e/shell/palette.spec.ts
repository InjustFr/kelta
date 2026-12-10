// The one palette (⌘K, ⌘P too: Work, Actions, Settings), the Home chords, ⌘J (attention.next) and the jumplist across projects.
import { expect, test } from '@playwright/test';

import { activeProject, boot, callsOf, dispatch, SESSIONS, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

test.describe('palette', () => {
  test('jumps to an editor of another project and focuses its pane', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    // A load, not an assertion: the palette chunk is lazy and takes seconds on a loaded machine (#485).
    await page.getByTestId('palette').waitFor();
    await page.getByTestId('palette-input').fill('billing nvim');
    await page
      .getByTestId('palette-item')
      .filter({ hasText: 'nvim' })
      .filter({ hasText: 'Billing' })
      .first()
      .click();

    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect.poll(() => activeProject(page)).toBe('billing');
    const focused = page.locator('[data-testid="pane"][data-focused="true"]');
    await expect(focused).toHaveCount(1);
    await expect(focused.locator('[data-testid="terminal-pane"]')).toHaveAttribute(
      'data-session-id',
      SESSIONS.billingNvim,
    );
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
  });

  test('a Claude work row opens its session page; Esc goes back to Home (#872)', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    await page.getByTestId('palette-input').fill('billing claude');
    const first = page.getByTestId('palette-item').first();
    await expect(first).toContainText('Billing');
    await expect(first).toContainText('Asks you');
    await page.keyboard.press('Enter');

    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.view)).toBe('overview');
    await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.billingClaude);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-pane')).toBeVisible();
    await expect(page.getByTestId('session-page')).toHaveCount(0);
  });

  test('a query matching one work yields one Work row (#872)', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    await page.getByTestId('palette-input').fill('rate-limit login');
    await expect(
      page.locator('[data-testid="palette-item"][data-group="Work"]').filter({ hasText: 'SHOP-142' }),
    ).toHaveCount(1);
  });

  test('⌘K shows the first row selected in the first frame, with no open animation (#660)', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' }); // the config reduces motion (#398); measure the real CSS
    await boot(page);
    await page.evaluate(() => {
      const w = window as unknown as { __firstFrame?: unknown };
      new MutationObserver((_, obs) => {
        const p = document.querySelector('[data-testid="palette"]');
        if (!p) return;
        obs.disconnect();
        const cs = getComputedStyle(p.closest('.k-sheet')!);
        const row = p.querySelector('[data-testid="palette-item"]');
        w.__firstFrame = {
          animation: cs.animationName,
          transition: cs.transitionDuration,
          selected: row?.getAttribute('aria-selected') ?? null,
        };
      }).observe(document.body, { childList: true, subtree: true });
    });
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    expect(await page.evaluate(() => (window as unknown as { __firstFrame?: unknown }).__firstFrame)).toEqual(
      {
        animation: 'none',
        transition: '0s',
        selected: 'true',
      },
    );
    await expect(page.getByTestId('palette-item').first()).toHaveClass(/selected/);
    await expect(page.getByTestId('palette').locator('.group').first()).toHaveText('Work');
  });

  test('the input is a combobox whose aria-activedescendant follows the selected row (#648)', async ({
    page,
  }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    const input = page.getByTestId('palette-input');
    const rows = page.getByTestId('palette-item');
    await expect(input).toHaveAttribute('role', 'combobox');
    await expect(input).toHaveAttribute('aria-expanded', 'true');
    await expect(input).toHaveAttribute(
      'aria-controls',
      (await page.getByTestId('palette').getByRole('listbox').getAttribute('id'))!,
    );
    await expect(input).toHaveAttribute('aria-activedescendant', (await rows.nth(0).getAttribute('id'))!);
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(1)).toHaveAttribute('aria-selected', 'true');
    await expect(input).toHaveAttribute('aria-activedescendant', (await rows.nth(1).getAttribute('id'))!);
    await page.keyboard.press('ArrowUp');
    await expect(input).toHaveAttribute('aria-activedescendant', (await rows.nth(0).getAttribute('id'))!);
  });

  test('empty query lists sessions with state icons first, actions with an icon', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    const rows = page.getByTestId('palette-item');
    const labels = await rows.locator('.label').allTextContents();
    const firstState = await rows.evaluateAll((els) => els.findIndex((e) => e.querySelector('[data-state]')));
    expect(firstState).toBeGreaterThanOrEqual(0);
    expect(firstState).toBeLessThan(labels.indexOf('Split right'));
    await expect(page.locator('[data-testid="palette-item"] [data-state="needs"]').first()).toBeVisible();
    await page.getByTestId('palette-input').fill('split right');
    await expect(rows.first()).toContainText('Split right');
    await expect(rows.first().locator('.k-icon')).toHaveCount(1);
  });

  test('lists workflow runs with their state icon', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('Validate coupon codes');
    await expect(page.getByTestId('palette').locator('.group')).toContainText(['Work']);
    const run = page
      .locator('[data-testid="palette-item"][data-group="Work"]')
      .filter({ hasText: 'Validate coupon codes' });
    await expect(run.locator('[data-state="failed"]')).toBeVisible();
    await run.click();
    await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', 'wf_f6a7b8c9');
  });

  test('finds actions, projects, tools and settings sections; no match offers New work', async ({ page }) => {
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
    await expect(page.getByTestId('palette-item').locator('.label')).toHaveText(['New work: zzzzqqq']);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('palette')).toHaveCount(0);
  });

  test('finds pull requests and settings keys (#420)', async ({ page }) => {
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
    await input.fill('font size');
    await expect(first).toContainText('Font size');
    await expect(first).toContainText('13');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="field"][data-path="terminal.font_size"]')).toHaveAttribute(
      'data-revealed',
      '',
    );
    await expect(page.getByRole('searchbox', { name: 'Search settings' })).toHaveValue('');
  });

  test('turns a setting on in place with Undo, ⌘↵ opens it in Settings (#478)', async ({ page }) => {
    await boot(page);
    const palette = page.getByTestId('palette');
    const first = page.getByTestId('palette-item').first();
    const reopen = async (): Promise<void> => {
      await page.keyboard.press('Control+Shift+K');
      await page.getByTestId('palette-input').fill('desktop notifications');
    };
    await reopen();
    await expect(first).toContainText('Desktop notifications');
    await expect(first).toHaveAttribute('aria-checked', 'true');
    await expect(palette.locator('.hints')).toContainText('Open in Settings');

    await page.keyboard.press('Enter');
    await expect(palette).toHaveCount(0);
    await expect
      .poll(async () => (await callsOf(page, 'settings_set')).at(-1)?.args)
      .toMatchObject({ layer: 'global', path: 'notifications.enabled', value: false });
    await expect(page.getByTestId('toasts')).toContainText('Desktop notifications turned off');

    await reopen();
    await expect(first).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Escape');

    await page.getByTestId('toasts').getByRole('button', { name: 'Undo' }).click();
    await expect
      .poll(async () => (await callsOf(page, 'settings_reset')).at(-1)?.args)
      .toMatchObject({ layer: 'global', path: 'notifications.enabled' });

    await reopen();
    await expect(first).toHaveAttribute('aria-checked', 'true');
    await page.keyboard.press('Control+Enter');
    await expect(page.locator('[data-testid="field"][data-path="notifications.enabled"]')).toHaveAttribute(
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

  test('"new" lists one New work entry with its chord, and ↩ opens the New sheet (#767)', async ({
    page,
  }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('new');
    const rows = page.getByTestId('palette-item');
    await expect(rows.locator('.label').filter({ hasText: /^New\b/ })).toHaveText(['New work']);
    await expect(rows.first().locator('.label')).toHaveText('New work');
    await expect(rows.first().locator('kbd')).toHaveAttribute('aria-label', /^(cmd|ctrl\+shift)\+n$/);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('capture')).toBeVisible();
  });

  test('a tool that is not installed ranks below every installed match (#767)', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('open');
    const rows = page.getByTestId('palette-item');
    await expect(rows.filter({ hasText: 'Open Sapling ISL' }).first()).toBeVisible();
    const labels = await rows.locator('.label').allTextContents();
    const missing = labels.indexOf('Open Sapling ISL');
    for (const l of ['Open lazygit', 'Open lazydocker', 'Open htop'])
      expect(labels.indexOf(l), l).toBeLessThan(missing);
    expect(labels.indexOf('Open Sapling ISL for project…')).toBeGreaterThan(missing);
  });

  test('a query that matches nothing offers New work with it; ↩ opens the sheet with the text (#767)', async ({
    page,
  }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('zzzqq');
    await expect(page.getByTestId('palette-item').locator('.label')).toHaveText(['New work: zzzqq']);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('palette')).toHaveCount(0);
    await expect(page.locator('#capture-text')).toHaveValue('zzzqq');
  });

  test('an action run from the palette comes back first under Recent, and a second pick moves to the front (#767)', async ({
    page,
  }) => {
    await boot(page);
    const run = async (query: string): Promise<void> => {
      await page.keyboard.press('Control+Shift+K');
      await page.getByTestId('palette-input').fill(query);
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('palette')).toHaveCount(0);
    };
    await run('zoom pane');
    await run('split right');
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    const rows = page.getByTestId('palette-item');
    await expect(page.getByTestId('palette').locator('.group').first()).toHaveText('Recent');
    await expect(rows.nth(0).locator('.label')).toHaveText('Split right');
    await expect(rows.nth(1).locator('.label')).toHaveText('Zoom pane');
    await page.getByTestId('palette-input').fill('>');
    await expect(page.getByTestId('palette').locator('.group')).not.toContainText(['Recent']);
  });

  test('⌘P opens the one palette; a project row switches to it (#660)', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+P');
    // A load, not an assertion: the palette chunk is lazy and takes seconds on a loaded machine (#485).
    await page.getByTestId('palette').waitFor();
    await expect(page.getByTestId('palette').locator('.group').first()).toHaveText('Work');
    await page.getByTestId('palette-input').fill('kelta tools');
    await page
      .getByTestId('palette-item')
      .filter({ has: page.locator('.label', { hasText: /^Kelta tools$/ }) })
      .click();
    await expect.poll(() => activeProject(page)).toBe('kelta-tools');
    await expect(page.locator('[data-testid="workspace"][data-project-id="kelta-tools"]')).toBeVisible();
  });

  test('⌘0 opens Home; ⌘E lands on Home now the board is gone', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+Digit0');
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'overview');
    await page.keyboard.press('Control+Shift+E');
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'overview');
  });

  test("⌘J opens the first decision's session page in Home's order", async ({ page }) => {
    await boot(page);
    await page.keyboard.press('Control+Shift+J');
    await expect(page.getByTestId('jump-hud')).toContainText(/^Failed · #138, 1 of \d+/);
    await expect(page.getByTestId('session-page')).toBeVisible();
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.view)).toBe('overview');
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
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
    await expect(page.getByTestId('session-page')).toBeVisible();
    await dispatch(page, 'nav.back');
    await expect(page.getByTestId('session-page')).toHaveCount(0);
    await dispatch(page, 'nav.back');
    await backToNvim();
    await dispatch(page, 'nav.forward');
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'overview');
    await dispatch(page, 'nav.back');
    await backToNvim();

    await ctl({ cmd: 'next' });
    await expect(page.getByTestId('jump-hud')).toContainText(/, 2 of \d+$/);
    await expect(page.getByTestId('session-page')).toBeVisible();
    await ctl({ cmd: 'back' });
    await expect(page.getByTestId('session-page')).toHaveCount(0);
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
