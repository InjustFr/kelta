import { expect, test, type Page } from '@playwright/test';

import { activeProject, boot, callsOf, cssColor, selectRow, unhost } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const dialog = (page: Page) => page.getByTestId('capture');
const text = (page: Page) => page.locator('#capture-text');
const activeTestId = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('data-testid') ?? null);

async function submitTask(page: Page, project: string, task: string, keys = 'Meta+Enter'): Promise<void> {
  await page.locator('#capture-project').selectOption(project);
  await text(page).focus();
  await page.keyboard.type(task);
  await page.keyboard.press(keys);
  await expect(text(page)).toHaveValue('');
  await expect(text(page)).toBeFocused();
}

const projectName = (page: Page, id: string) =>
  page.evaluate((i) => window.__kelta!.stores.projects.byId(i)?.name ?? i, id);

test.describe('new work', () => {
  test.beforeEach(({ page }) => boot(page, 'macos'));

  test('⌘N opens it from Home with no animation and Esc gives focus and view back', async ({ page }) => {
    await page.getByTestId('header-home').click();
    await page.getByTestId('home-pane').waitFor();
    const before = await activeTestId(page);
    expect(before).not.toBeNull();
    await page.keyboard.press('Meta+N');
    await expect(dialog(page)).toBeVisible();
    await expect(text(page)).toBeFocused();
    await expect(text(page)).toHaveAttribute('placeholder', 'What should get done?');
    expect(
      await dialog(page).evaluate(
        (el) => el.closest('[role="dialog"]')!.getAnimations({ subtree: true }).length,
      ),
    ).toBe(0);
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

  test('⌘T is an alias: it opens New work', async ({ page }) => {
    await page.keyboard.press('Meta+T');
    await expect(dialog(page)).toBeVisible();
    await expect(page.getByTestId('new-session')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
  });

  test('icons: folder-git-2 project, a Start button with the chord, bot log lines', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await expect(dialog(page).locator('use[href="#i-folder-git-2"]')).toHaveCount(1);
    await expect(page.getByTestId('capture-start')).toHaveAttribute('title', /⌘/);
    await text(page).focus();
    await page.keyboard.type('Fix the login flake');
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    await expect(page.getByTestId('capture-log-line').locator('use[href="#i-bot"]')).toHaveCount(1);
  });

  test('three tasks in two projects make three worktree starts and three log lines; the view does not move', async ({
    page,
  }) => {
    expect(await activeProject(page)).toBe('shop');
    const tab = () => page.evaluate(() => window.__kelta!.stores.layout.get('shop')?.active_tab);
    const tabBefore = await tab();
    const billing = await projectName(page, 'billing');
    await page.keyboard.press('Meta+N');
    await submitTask(page, 'shop', 'Fix the login flake');
    await submitTask(page, 'billing', 'Update invoice totals');
    await submitTask(page, 'billing', 'Refactor the tax module');

    const lines = page.getByTestId('capture-log-line');
    await expect(lines).toHaveCount(3);
    await expect(lines.nth(0)).toContainText('Started Claude in Shop');
    await expect(lines.nth(1)).toContainText(`Started Claude in ${billing}`);
    await expect(lines.nth(2)).toContainText(`Started Claude in ${billing}`);
    await expect(lines.nth(0)).toContainText('Working');
    const starts = await callsOf(page, 'work_start');
    expect(starts.map((c) => (c.args?.plan as { project_id: string }).project_id)).toEqual([
      'shop',
      'billing',
      'billing',
    ]);
    expect(await callsOf(page, 'session_spawn_template')).toHaveLength(0);
    expect((await callsOf(page, 'work_plan'))[0]?.args?.source).toMatchObject({
      kind: 'branch',
      name: '',
      task: 'Fix the login flake',
    });
    expect(await activeProject(page)).toBe('shop');
    expect(await tab()).toBe(tabBefore);
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
  });

  test('three tasks get three tabs named from their tasks, Working, focus kept (#653)', async ({ page }) => {
    const tab = () => page.evaluate(() => window.__kelta!.stores.layout.get('shop')?.active_tab);
    const tabBefore = await tab();
    await page.keyboard.press('Meta+N');
    for (const task of [
      'Fix the login flake',
      'Rewrite the invoice totals so that rounding happens per line',
      'Bump deps',
    ])
      await submitTask(page, 'shop', task);
    await expect(page.getByTestId('capture-log-line')).toHaveCount(3);
    for (const name of ['Fix the login flake', 'Rewrite the invoice totals so that', 'Bump deps']) {
      const row = page
        .locator('[data-testid="sidebar-session"][data-project-id="shop"]')
        .filter({ hasText: name });
      await expect(row).toHaveCount(1);
      await expect(row).toHaveAttribute('data-state', 'working');
    }
    expect(await tab()).toBe(tabBefore);
    await expect(text(page)).toBeFocused();
  });

  test('a task typed while the first one starts is queued, not lost', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await text(page).focus();
    await page.keyboard.type('first');
    await page.keyboard.press('Meta+Enter');
    await page.keyboard.type('second');
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(2);
    await expect(text(page)).toHaveValue('');
    expect(await callsOf(page, 'work_start')).toHaveLength(2);
  });

  test('keys: Enter and ⇧Enter add lines, ⌘↩ starts', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await page.keyboard.type('b');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('c');
    await expect(text(page)).toHaveValue('a\nb\nc');
    expect(await callsOf(page, 'work_start')).toHaveLength(0);
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    expect((await callsOf(page, 'work_plan'))[0]?.args?.source).toMatchObject({ task: 'a\nb\nc' });
    await page.keyboard.press('Escape');
  });

  test('an empty task starts nothing and says to describe the work', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-error')).toHaveText('Describe the work first.');
    await page.keyboard.press('Meta+Shift+Enter');
    await page.getByTestId('capture-start').click();
    await expect(page.getByTestId('capture-log-line')).toHaveCount(0);
    expect(await callsOf(page, 'work_plan')).toHaveLength(0);
    expect(await callsOf(page, 'work_start')).toHaveLength(0);
    expect(await callsOf(page, 'tracker_create')).toHaveLength(0);
  });

  test('the start key works from the project select and the empty error clears on typing', async ({
    page,
  }) => {
    await page.keyboard.press('Meta+N');
    await page.keyboard.press('Tab');
    await expect(page.locator('#capture-project')).toBeFocused();
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-error')).toHaveText('Describe the work first.');
    expect(await callsOf(page, 'work_start')).toHaveLength(0);
    await text(page).fill('Fix x');
    await expect(page.getByTestId('capture-error')).toHaveCount(0);
    await page.locator('#capture-project').focus();
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    await page.keyboard.press('Escape');
  });

  test('the sheet teaches its keys', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    const keys = page.getByTestId('capture-keys');
    await expect(keys).toContainText('⌘↩ Start');
    await expect(keys).toContainText('⌥↩ Start and open');
    await expect(keys).toContainText('⌘⇧↩ File ticket and run kelta-ticket-pass');
    await expect(keys).toContainText('⌥↑/⌥↓ Project');
  });

  test('Tab walks the field, the project and Start without changing the project', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#capture-project')).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('capture-start')).toBeFocused();
    await expect(page.locator('#capture-project')).toHaveValue('shop');
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(text(page)).toBeFocused();
    await expect(page.locator('#capture-project')).toHaveValue('shop');
  });

  test('⌥↓ and ⌥↑ switch the project and a live region names it', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    const live = page.getByTestId('capture-project-live');
    await expect(live).toHaveAttribute('role', 'status');
    await expect(page.locator('#capture-project')).toHaveValue('shop');
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.locator('#capture-project')).toHaveValue('billing');
    await expect(live).toHaveText(`Project: ${await projectName(page, 'billing')}`);
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(page.locator('#capture-project')).toHaveValue('shop');
    await expect(live).toHaveText('Project: Shop');
  });

  test('a failed start shows one message: inline while open, a toast once closed (#796)', async ({
    page,
  }) => {
    await page.evaluate(() =>
      window.__keltaMock!.failNext('work_start', { code: 'network', message: 'no claude' }),
    );
    await page.keyboard.press('Meta+N');
    await text(page).focus();
    await page.keyboard.type('one');
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-error')).toContainText('no claude');
    await expect(text(page)).toHaveValue('one');
    await expect(page.getByTestId('toasts').getByText(/no claude/)).toHaveCount(0);
    await page.evaluate(() => {
      const w = window as unknown as { releaseStart: (e?: unknown) => void };
      w.releaseStart = window.__keltaMock!.holdNext('work_start') as never;
    });
    await page.keyboard.press('Meta+Enter');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await page.evaluate(() =>
      (window as unknown as { releaseStart: (e: object) => void }).releaseStart({
        code: 'network',
        message: 'no claude',
      }),
    );
    await expect(
      page.getByTestId('toasts').getByText(/Could not start Claude in .*: one: no claude/),
    ).toBeVisible();
  });

  test('⌘1-9 keep their global meaning while the sheet is open (physical keys)', async ({ page }) => {
    await unhost(page);
    await page.keyboard.press('Meta+N');
    const nth = (n: number) =>
      page
        .getByTestId('sidebar-session')
        .nth(n - 1)
        .getAttribute('data-id');
    const shown = () => page.getByTestId('session-page').getAttribute('data-id');
    const [first, third] = [(await nth(1))!, (await nth(3))!];
    await page.keyboard.press('Meta+3');
    await expect.poll(shown).toBe(third);
    await expect(dialog(page)).toBeVisible();
    await expect(text(page)).toBeFocused();
    // AZERTY types & on the first digit key: the physical code decides.
    await page.evaluate(() =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: '&',
          code: 'Digit1',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    await expect.poll(shown).toBe(first);
    await expect(dialog(page)).toBeVisible();
  });

  test('tickets with ⌘⇧↩ file and run ticket-pass', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-project').selectOption('shop');
    for (let n = 1; n <= 2; n++) {
      await text(page).focus();
      await page.keyboard.type(`Ticket ${n}`);
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type(`details ${n}`);
      await page.keyboard.press('Meta+Shift+Enter');
      await expect(text(page)).toHaveValue('');
    }
    const lines = page.getByTestId('capture-log-line');
    await expect(lines).toHaveCount(4);
    const files = await callsOf(page, 'tracker_create');
    expect(files).toHaveLength(2);
    expect(files[0]?.args).toMatchObject({ project_id: 'shop', title: 'Ticket 1', body_md: 'details 1' });
    const runs = await callsOf(page, 'workflow_run');
    expect(runs).toHaveLength(2);
    for (const r of runs) expect(r.args).toMatchObject({ workflow: 'kelta-ticket-pass', project_id: 'shop' });
    for (let i = 0; i < 2; i++) {
      await expect(lines.nth(2 * i)).toHaveText(/Filed SHOP-\d+ in Shop/);
      await expect(lines.nth(2 * i + 1)).toHaveText(/Started kelta-ticket-pass on SHOP-\d+/);
    }
    await expect(lines.locator('use[href="#i-ticket"]')).toHaveCount(2);
    await expect(lines.locator('use[href="#i-workflow"]')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Meta+0');
    const rows = page.getByTestId('home-row');
    await expect(rows.filter({ hasText: 'Ticket 1' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'Ticket 2' })).toHaveCount(1);
    await expect(rows.filter({ hasText: 'kelta-ticket-pass · SHOP' })).toHaveCount(0);
  });

  test('a project without a tracker keeps the text on ⌘⇧↩ and still starts Claude with ⌘↩', async ({
    page,
  }) => {
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-project').selectOption('home');
    await text(page).focus();
    await page.keyboard.type('x');
    await page.keyboard.press('Meta+Shift+Enter');
    await expect(page.getByTestId('capture-error')).toHaveText(
      'Home has no tracker. Add one in Settings › Sources.',
    );
    await expect(text(page)).toHaveValue('x');
    expect(await callsOf(page, 'tracker_create')).toHaveLength(0);
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    const spawns = await callsOf(page, 'session_spawn_template');
    expect(spawns).toHaveLength(1);
    expect(spawns[0]?.args).toMatchObject({ project_id: 'home' });
  });

  test('the no-tracker message links to Settings › Sources (#796)', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-project').selectOption('home');
    await text(page).focus();
    await page.keyboard.type('x');
    await page.keyboard.press('Meta+Shift+Enter');
    await page.getByTestId('capture-sources').click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByTestId('settings-pane')).toBeVisible();
    expect(await callsOf(page, 'tracker_create')).toHaveLength(0);
  });

  test('⌘⇧N no longer opens the New work item sheet', async ({ page }) => {
    await page.keyboard.press('Meta+Shift+N');
    await expect(page.getByRole('dialog', { name: 'New work item' })).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.sheets.length)).toBe(0);
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.overlay)).toBeNull();
  });

  test('starts Claude, then ticket-pass, without closing; both rows show on the list', async ({ page }) => {
    await page.getByTestId('header-home').click();
    await page.getByTestId('home-pane').waitFor();
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-project').selectOption('shop');
    await text(page).focus();
    await page.keyboard.type('Fix the login flake');
    await page.keyboard.press('Meta+Enter');
    await expect(text(page)).toHaveValue('');
    await page.keyboard.type('Add dark mode');
    await page.keyboard.press('Meta+Shift+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(3);
    await expect(dialog(page)).toBeVisible();
    const ids = await page.evaluate(() => {
      const st = window.__kelta!.stores;
      const claude = st.work.all.find((w) => w.title === 'Fix the login flake')?.session_ids[0];
      const run = st.work.all.find((w) => w.run?.name === 'kelta-ticket-pass')?.run?.session_id;
      return { claude, run };
    });
    expect(ids.claude).toBeTruthy();
    expect(ids.run).toBeTruthy();
    for (const id of [ids.claude, ids.run])
      await expect(page.locator(`[data-testid="home-row"][data-id="${id}"]`)).toHaveCount(1);
  });

  test('the log link opens the started work on its session page (#872)', async ({ page }) => {
    await page.getByTestId('header-home').click();
    await page.getByTestId('home-pane').waitFor();
    await page.keyboard.press('Meta+N');
    await page.locator('#capture-project').selectOption('shop');
    await text(page).focus();
    await page.keyboard.type('Fix the login flake');
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    const id = await page.evaluate(
      () => window.__kelta!.stores.work.all.find((w) => w.title === 'Fix the login flake')?.session_ids[0],
    );
    await page
      .getByTestId('capture-log-line')
      .getByRole('button', { name: 'Started Claude in Shop' })
      .click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id!);
    expect(await page.evaluate(() => window.__kelta!.stores.ui.view)).toBe('overview');
  });

  const sessionOf = (page: Page, task: string) =>
    page.evaluate(
      (title) => window.__kelta!.stores.work.all.find((w) => w.title === title)?.session_ids[0],
      task,
    );
  const homeRow = (page: Page, id: string) => page.locator(`[data-testid="home-row"][data-id="${id}"]`);

  test('closing the sheet after a start selects the new row on Home (#873)', async ({ page }) => {
    await page.getByTestId('header-home').click();
    await page.getByTestId('home-pane').waitFor();
    await page.keyboard.press('Meta+N');
    await submitTask(page, 'shop', 'Fix the login flake');
    await submitTask(page, 'shop', 'Bump deps');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(2);
    await page.keyboard.press('Escape');
    const row = homeRow(page, (await sessionOf(page, 'Bump deps'))!);
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await expect(row).toBeInViewport();
  });

  test('Esc before the start resolves still selects the new row (#873)', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.evaluate(() => {
      const w = window as unknown as { releaseStart: () => void };
      w.releaseStart = window.__keltaMock!.holdNext('work_start') as never;
    });
    await submitTask(page, 'shop', 'Fix the login flake');
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as unknown as { releaseStart: () => void }).releaseStart());
    await page.keyboard.press('Meta+0');
    await expect.poll(() => sessionOf(page, 'Fix the login flake')).toBeTruthy();
    const row = homeRow(page, (await sessionOf(page, 'Fix the login flake'))!);
    await expect(row).toHaveAttribute('aria-selected', 'true');
  });

  for (const from of ['Home', 'a session tab']) {
    test(`a start from ${from} that waited for a Claude slot is selected (#873)`, async ({ page }) => {
      if (from === 'Home') {
        await page.getByTestId('header-home').click();
        await page.getByTestId('home-pane').waitFor();
      }
      await page.evaluate(() => {
        (
          window.__keltaMock!.state.settings.value as unknown as { claude: { max_live: number } }
        ).claude.max_live = 1;
        window.__keltaMock!.state.settings.sources['claude.max_live'] = 'global';
      });
      await page.keyboard.press('Meta+N');
      await submitTask(page, 'shop', 'Fix the login flake');
      await expect(page.getByTestId('capture-log-line')).toContainText('Waiting for a Claude slot');
      await page.getByTestId('capture-log-start').click();
      await expect(text(page)).toBeFocused();
      await expect.poll(() => sessionOf(page, 'Fix the login flake')).toBeTruthy();
      await page.evaluate(
        (id) => {
          const mock = window.__keltaMock!;
          const s = mock.state.sessions.find((x) => x.id === id)!;
          Object.assign(s, { status: 'needs_input', attention: 'needs_input' });
          mock.emit({ type: 'session.updated', session: structuredClone(s) });
        },
        (await sessionOf(page, 'Fix the login flake'))!,
      );
      await page.keyboard.press('Escape');
      await expect(dialog(page)).toBeHidden();
      await page.keyboard.press('Meta+0');
      const row = homeRow(page, (await sessionOf(page, 'Fix the login flake'))!);
      await expect(row).toHaveAttribute('aria-selected', 'true');
    });
  }

  test('a failed Start now keeps the focus in the sheet (#971)', async ({ page }) => {
    await page.evaluate(() => {
      (
        window.__keltaMock!.state.settings.value as unknown as { claude: { max_live: number } }
      ).claude.max_live = 1;
      window.__keltaMock!.state.settings.sources['claude.max_live'] = 'global';
      window.__keltaMock!.failNext('work_start_now', { code: 'network', message: 'no claude' });
    });
    await page.keyboard.press('Meta+N');
    await submitTask(page, 'shop', 'Fix the login flake');
    await page.getByTestId('capture-log-start').click();
    await expect(page.getByTestId('toasts')).toContainText('Start now');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
  });

  for (const from of ['Home', 'a session tab']) {
    test(`⌥↩ from ${from} starts and opens the session page (#873)`, async ({ page }) => {
      if (from === 'Home') {
        await page.getByTestId('header-home').click();
        await page.getByTestId('home-pane').waitFor();
      }
      await page.keyboard.press('Meta+N');
      await page.locator('#capture-project').selectOption('shop');
      await text(page).focus();
      await page.keyboard.type('Fix the login flake');
      await page.keyboard.press('Alt+Enter');
      await expect(dialog(page)).toBeHidden();
      await expect.poll(() => sessionOf(page, 'Fix the login flake')).toBeTruthy();
      const id = (await sessionOf(page, 'Fix the login flake'))!;
      await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
      expect(await callsOf(page, 'work_start')).toHaveLength(1);
      await page.keyboard.press('Meta+0');
      await expect(homeRow(page, id)).toHaveAttribute('aria-selected', 'true');
    });
  }

  test('Esc keeps the unsent text for the next ⌘N (#873)', async ({ page }) => {
    await page.keyboard.press('Meta+N');
    await page.keyboard.type('half a thought');
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toBeHidden();
    await page.keyboard.press('Meta+N');
    await expect(text(page)).toHaveValue('half a thought');
    await page.keyboard.press('Meta+Enter');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Meta+N');
    await expect(text(page)).toHaveValue('');
  });

  test('with a Shop row focused, N opens on Shop; ⌥↓ moves to the next project', async ({ page }) => {
    await page.getByTestId('header-home').click();
    const row = page
      .locator('[data-testid="home-lane"] [data-testid="home-row"][data-project="shop"]:not([data-terminal])')
      .first();
    await selectRow(page, row);
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('n');
    await expect(page.locator('#capture-project')).toHaveValue('shop');
    await expect(text(page)).toBeFocused();
    await page.keyboard.press('Alt+ArrowDown');
    await expect(page.locator('#capture-project')).toHaveValue('billing');
    await page.keyboard.press('Alt+ArrowUp');
    await expect(page.locator('#capture-project')).toHaveValue('shop');
  });

  test('a Home pane beside a focused terminal gives no lane: N opens on the active project', async ({
    page,
  }) => {
    const project = (await activeProject(page)) ?? '';
    await page.evaluate((p) => {
      window.__kelta!.stores.layout.open(p, {
        content: { kind: 'overview' },
        placement: 'split_right',
        focus: false,
        tab_title: null,
        work_item_id: null,
      });
    }, project);
    await expect(page.getByTestId('home-pane')).toBeVisible();
    await page.locator('[data-testid="pane"][data-focused="true"]').click();
    await page.keyboard.press('Meta+N');
    await expect(page.locator('#capture-project')).toHaveValue(project);
  });

  test('the Start button and a project pick hand the keyboard back to the field; a held ⌘↩ starts once', async ({
    page,
  }) => {
    await page.keyboard.press('Meta+N');
    await page.keyboard.type('first');
    await page.getByTestId('capture-start').click();
    await expect(text(page)).toBeFocused();
    await page.locator('#capture-project').selectOption('billing');
    await expect(text(page)).toBeFocused();
    await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
    const before = (await callsOf(page, 'work_start')).length;
    await page.keyboard.type('second');
    await page.keyboard.down('Meta');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await page.keyboard.up('Meta');
    await expect(page.getByTestId('capture-log-line')).toHaveCount(2);
    expect(await callsOf(page, 'work_start')).toHaveLength(before + 1);
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

    test(`screenshots ${colorScheme}, empty, with a three-line log and with tickets`, async ({ page }) => {
      await boot(page, 'macos');
      await page.keyboard.press('Meta+N');
      await expect(dialog(page)).toBeVisible();
      const shot = async (name: string): Promise<void> => {
        const path = test.info().outputPath(`${name}.png`);
        await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
        await test.info().attach(name, { path, contentType: 'image/png' });
      };
      await shot(`capture-${colorScheme}-empty`);
      const select = page.locator('#capture-project');
      await expect(select).toHaveCSS('appearance', 'none');
      await expect(select).toHaveCSS('border-top-color', await cssColor(page, 'var(--rule-control)'));
      await submitTask(page, 'shop', 'Fix the login flake');
      await submitTask(page, 'billing', 'Update invoice totals');
      await submitTask(page, 'billing', 'Refactor the tax module');
      await expect(page.getByTestId('capture-log-line')).toHaveCount(3);
      await shot(`capture-${colorScheme}-log`);
      await page.locator('#capture-project').selectOption('shop');
      await text(page).focus();
      await page.keyboard.type('Add dark mode');
      await page.keyboard.press('Shift+Enter');
      await page.keyboard.type('Follow the system theme');
      await page.keyboard.press('Meta+Shift+Enter');
      await expect(page.getByTestId('capture-log-line')).toHaveCount(5);
      await shot(`capture-${colorScheme}-ticket-log`);
    });
  });
}
