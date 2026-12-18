import { expect, type Page, test } from '@playwright/test';

import {
  activeProject,
  boot,
  callLog,
  callsOf,
  dispatch,
  SESSIONS,
  waitForAttached,
  withTracker,
  toShopPage,
  gotoTab,
} from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(({ page }) => withTracker(page));

test.describe('project switching', () => {
  test('never kills a session and re-attaches pooled views without a snapshot', async ({ page }) => {
    await boot(page);
    const shopSessions = [SESSIONS.shopClaude, SESSIONS.shopNvim];
    const attachesOf = async (id: string): Promise<number> =>
      (await callsOf(page, 'session_attach')).filter((c) => c.args?.id === id).length;
    for (const id of shopSessions) expect(await attachesOf(id)).toBe(1);

    await gotoTab(page, 'billing', 'billing-t1');
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(page.locator('[data-testid="workspace"][data-project-id="billing"]')).toBeVisible();
    await waitForAttached(page, 3);

    await gotoTab(page, 'shop', 'shop-t1');
    await expect.poll(() => activeProject(page)).toBe('shop');
    await waitForAttached(page, 2);

    expect((await callLog(page)).filter((c) => c.cmd === 'session_kill')).toEqual([]);
    const detached = (await callsOf(page, 'session_detach')).map((c) => c.args?.id);
    for (const id of shopSessions) expect(detached).not.toContain(id);
    for (const id of shopSessions) expect(await attachesOf(id)).toBe(1);
    await expect(page.locator('[data-project-id="shop"] .xterm')).toHaveCount(2);
  });

  const warmSwitches = async (page: Page): Promise<{ ms: number[]; created: number; attached: number }> => {
    await boot(page);
    await page.evaluate(() => {
      const mock = window.__keltaMock!;
      (mock.state.settings.value as { terminal: { max_live_views: number } }).terminal.max_live_views = 3;
      mock.emit({
        type: 'settings.changed',
        layers: ['global'],
        paths: ['terminal.max_live_views'],
        requires_restart: [],
      });
    });
    await page.waitForFunction(() => window.__kelta!.stores.settings.value()?.terminal.max_live_views === 3);
    const goto = async (n: number): Promise<void> => {
      await page.evaluate(
        (i) => window.__kelta!.actions.dispatch(i === 4 ? 'project.next' : 'project.prev'),
        n,
      );
      await dispatch(page, 'page.terminal');
    };
    const tag = (): Promise<void> =>
      page.evaluate(() =>
        document.querySelectorAll('.xterm').forEach((x) => x.setAttribute('data-warm', '')),
      );
    await goto(4);
    await expect(page.locator('[data-testid="workspace"][data-project-id="billing"] .xterm')).toHaveCount(3);
    await tag();
    await goto(1);
    await expect(page.locator('[data-testid="workspace"][data-project-id="shop"] .xterm')).toHaveCount(2);
    await tag();

    const attaches = async (): Promise<number> => (await callsOf(page, 'session_attach')).length;
    const before = await attaches();
    const run = await page.evaluate(async () => {
      let created = 0;
      const wait = (selector: string, count: number): Promise<number> =>
        new Promise((resolve) => {
          const t0 = performance.now();
          const check = (): boolean => document.querySelectorAll(selector).length >= count;
          const obs = new MutationObserver(() => {
            if (check()) {
              obs.disconnect();
              resolve(performance.now() - t0);
            }
          });
          obs.observe(document.body, { childList: true, subtree: true });
          void window
            .__kelta!.actions.dispatch(window.__switchTo!)
            .then(() => window.__kelta!.actions.dispatch('page.terminal'));
        });
      const ms: number[] = [];
      for (let i = 0; i < 8; i += 1) {
        window.__switchTo = i % 2 === 0 ? 'project.next' : 'project.prev';
        const sel =
          i % 2 === 0
            ? '[data-testid="workspace"][data-project-id="billing"] .xterm'
            : '[data-testid="workspace"][data-project-id="shop"] .xterm';
        ms.push(await wait(sel, i % 2 === 0 ? 3 : 2));
        created += document.querySelectorAll(`${sel}:not([data-warm])`).length;
        await new Promise((r) => setTimeout(r, 50));
      }
      return { ms, created };
    });
    return { ...run, attached: (await attaches()) - before };
  };

  test('a warm project switch re-parents pooled views and attaches nothing', async ({ page }) => {
    const { created, attached } = await warmSwitches(page);
    expect({ created, attached }).toEqual({ created: 0, attached: 0 });
  });

  test('a warm project switch takes at most 50 ms', async ({ page }) => {
    test.skip(!!process.env.CI, 'absolute budget measures the runner');
    const { ms } = await warmSwitches(page);
    test.info().annotations.push({ type: 'timings-ms', description: ms.map((t) => t.toFixed(1)).join(', ') });
    for (const t of ms) expect(t).toBeLessThanOrEqual(50);
    const measures = await page.evaluate(() =>
      performance.getEntriesByName('kelta.project_switch').map((e) => e.duration),
    );
    expect(measures.length).toBeGreaterThan(0);
    for (const t of measures.slice(-8)) expect(t).toBeLessThanOrEqual(50);
  });

  test('sidebar: row states', async ({ page }) => {
    await boot(page);
    const row = (tab: string) => page.locator(`[data-testid="sidebar-session"][data-tab-id="${tab}"]`);
    await expect(row('billing-t1')).toHaveAttribute('data-state', 'needs');
    await expect(row('shop-t1')).toHaveAttribute('data-state', 'working');
  });

  test('a backend ui.open request opens the pane and brings its project to the front', async ({ page }) => {
    await boot(page);
    await page.evaluate(() =>
      window.__keltaMock!.emit({
        type: 'ui.open',
        project_id: 'billing',
        request: {
          content: { kind: 'diagnostics' },
          placement: 'new_tab',
          focus: true,
          tab_title: 'Diagnostics',
          work_item_id: null,
        },
      }),
    );
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(
      page.getByTestId('sidebar-session').filter({ hasText: 'Diagnostics' }).last(),
    ).toHaveAttribute('aria-current', 'page');
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
  });

  test('a terminal row of another project opens from Now, with its pane focused', async ({ page }) => {
    await boot(page);
    await dispatch(page, 'inbox.open');
    await expect(page.getByTestId('global-host')).toBeVisible();
    await toShopPage(page);
    const row = page.locator('[data-testid="sidebar-session"][data-tab-id="billing-t1"]');
    await row.click();
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(row).toHaveAttribute('aria-current', 'page');
    await page.keyboard.press('t');
    await expect(
      page.locator(
        '[data-testid="workspace"][data-project-id="billing"] [data-testid="pane"][data-focused="true"]',
      ),
    ).toHaveCount(1);
  });

  test('closing a project keeps its sessions running unless stop is chosen', async ({ page }) => {
    await boot(page);
    const tools = page.locator('[data-testid="sidebar-session"][data-project-id="kelta-tools"]');
    await tools.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Close project', exact: true }).click();
    await expect(tools).toHaveCount(0);
    expect((await callsOf(page, 'project_close'))[0]?.args).toMatchObject({
      id: 'kelta-tools',
      kill_sessions: false,
    });
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
  });

  test('a closed project reopens from the palette', async ({ page }) => {
    await boot(page);
    const tools = page.locator('[data-testid="sidebar-session"][data-project-id="kelta-tools"]');
    const items = page.getByTestId('palette-item');
    const close = async () => {
      await tools.first().click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Close project', exact: true }).click();
      await expect(tools).toHaveCount(0);
    };
    await close();
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette').waitFor();
    await page.getByTestId('palette-input').fill('kelta tools');
    await items.filter({ has: page.locator('.label', { hasText: /^Kelta tools$/ }) }).click();
    await expect(tools.first()).toBeVisible();
    await expect.poll(() => activeProject(page)).toBe('kelta-tools');
  });
});

declare global {
  interface Window {
    __switchTo?: string;
  }
}
