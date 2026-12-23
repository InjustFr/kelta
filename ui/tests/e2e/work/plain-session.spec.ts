import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, cssColor, dispatch, hostClaude, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const writes = (page: Page, id: string) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === id)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

async function plainPage(page: Page, inPlace = false): Promise<void> {
  if (!inPlace) await hostClaude(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  });
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
}

test('a plain session page is its terminal: no columns, nothing to write in but the terminal', async ({
  page,
}) => {
  await boot(page);
  await plainPage(page, true);
  await expect(page.getByTestId('session-centre').getByTestId('terminal-pane').first()).toBeVisible();
  for (const id of ['session-left', 'session-aside', 'session-reply', 'claude-reply'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await expect(page.getByTestId('key-footer')).not.toContainText(/Write to Claude|Pause/);
  const width = (id: string) => page.getByTestId(id).evaluate((e) => e.getBoundingClientRect().width);
  expect(await width('session-centre')).toBe(await width('session-page'));
});

test('an orchestrator session lists its runs on the right, and Enter opens a run page', async ({ page }) => {
  await boot(page);
  await plainPage(page, true);
  await expect(page.getByTestId('session-runs')).toHaveCount(0);
  const [first, second] = await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const host = mock.state.sessions.find((x) => x.id === id)!;
    host.hosts_run = false;
    mock.emit({ type: 'session.updated', session: structuredClone(host) });
    const uuid = host.claude!.session_uuid;
    const base = mock.state.workflowRuns.find((r) => r.status == null)!;
    const run = (i: number) => ({
      ...base,
      run_id: `wf_orch_${i}`,
      session_uuid: uuid,
      workflow: 'ticket-pass',
      phases: ['Spec', 'Code'],
      phase: 'Spec',
      started_at_ms: Date.now() - 60_000 + i,
      last_activity_ms: Date.now(),
      ticket_key: `SHOP-${900 + i}`,
      title: `Run ${i}`,
    });
    window.__kelta!.stores.layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.map((x) =>
        x.id === 'shop-t1' && x.root.type === 'split' ? { ...x, root: x.root.children[0]! } : x,
      ),
    }));
    mock.state.workflowRuns = [run(0), run(1)];
    window.__kelta!.stores.workflowRuns.list = structuredClone(mock.state.workflowRuns);
    return mock.state.workflowRuns.map((r) => r.run_id);
  }, SESSIONS.shopClaude);
  const runs = page.getByTestId('session-run');
  await expect(runs).toHaveCount(2);
  const box = (id: string) => page.getByTestId(id).evaluate((e) => e.getBoundingClientRect().toJSON());
  const centre = await box('session-centre');
  const list = await box('session-runs');
  expect(list.left).toBeGreaterThanOrEqual(centre.right);
  expect(list.right).toBeLessThanOrEqual((await box('session-page')).right);
  expect(list.top).toBeLessThan(centre.top + centre.height / 2);

  await page.evaluate(() => {
    window.__keltaMock!.state.workflowRuns[0]!.phase = 'Code';
  });
  await expect(runs.first()).toContainText('Code, Working', { timeout: 10_000 });

  await page.setViewportSize({ width: 1000, height: 700 });
  await expect(page.getByTestId('session-runs')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Workflow runs' }).click();
  await expect(runs).toHaveCount(2);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByTestId('session-page').focus();
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(runs.first()).toBeFocused({ timeout: 100 });
  }).toPass();
  await page.keyboard.press('Tab');
  await expect(page.locator(`[data-testid="session-run"][data-id="${second}"]`)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', second!);
  await expect(page.getByTestId('session-page')).toBeFocused();
  await expect(page.getByTestId('session-workflow')).toContainText('ticket-pass');
  expect(first).not.toBe(second);
});

test('an asking session keeps the Asks you word in the panel heading, in the signal ink', async ({
  page,
}) => {
  await boot(page);
  await plainPage(page);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    s.claude!.question = { question: 'Which one?', options: ['Alpha', 'Beta'], body_html: null };
    Object.assign(s, { status: 'working', status_at_ms: Date.now() });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  const heading = page.getByTestId('session-turn-heading');
  await expect(heading).toHaveText('Asks you');
  await expect(heading).toHaveCSS('color', await cssColor(page, 'var(--signal-text)'));
});

test('a closed session shows no state word on its page', async ({ page }) => {
  await boot(page);
  await plainPage(page);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { lifecycle: 'exited', status: 'exited', exit_code: 0, status_at_ms: Date.now() });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  await expect(page.getByTestId('session-status')).not.toContainText(/Your turn|Finished/);
});

const attaches = (page: Page, id: string) =>
  callsOf(page, 'session_attach').then((calls) => calls.filter((c) => c.args?.id === id));

test('a live Claude in Kelta shows its terminal in place: T focuses it, page keys stay inert, Esc goes to Claude', async ({
  page,
}) => {
  await boot(page);
  await plainPage(page, true);
  const root = page.getByTestId('session-page');
  const pane = page
    .getByTestId('session-centre')
    .locator(`[data-testid="terminal-pane"][data-session-id="${SESSIONS.shopClaude}"]`);
  await expect(pane).toBeVisible();
  await expect(pane.locator('.xterm-rows')).toContainText('kelta mock session');
  await expect(page.getByTestId('session-turn')).toHaveCount(0);
  await expect(page.getByTestId('session-terminal')).toHaveCount(0);
  expect(await callsOf(page, 'session_spawn')).toHaveLength(0);
  await expect(root).toBeFocused();

  await page.keyboard.press('t');
  const textarea = pane.locator('.xterm-helper-textarea');
  await expect(textarea).toBeFocused();
  await page.keyboard.type('ax d');
  await page.keyboard.press('Enter');
  await expect.poll(() => writes(page, SESSIONS.shopClaude).then((w) => w.join(''))).toBe('ax d\r');
  await page.keyboard.press('Shift+P');
  await page.keyboard.press('Escape');
  await expect.poll(() => writes(page, SESSIONS.shopClaude).then((w) => w.join(''))).toBe('ax d\rP\x1b');
  await expect(root).toBeVisible();

  await page.keyboard.press('Control+Shift+Escape');
  await expect(root).toBeFocused();
  expect((await writes(page, SESSIONS.shopClaude)).join('')).toBe('ax d\rP\x1b');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
});

test('in place, nav.back and the Back button land on the Home row, also from the terminal', async ({
  page,
}) => {
  await boot(page);
  await plainPage(page, true);
  const back = page.getByTestId('session-back');
  await expect(back).toHaveText('Home');
  await expect(back).toHaveAttribute('aria-label', 'Back to Home');
  await expect(back).toHaveAttribute('title', /\(Esc\)$/);
  await page.keyboard.press('t');
  await expect(page.getByTestId('session-page').locator('.xterm-helper-textarea').first()).toBeFocused();
  await page.keyboard.press('Control+Alt+Shift+[');
  await expect(page.getByTestId('home-listbox')).toHaveAttribute(
    'aria-activedescendant',
    `home-row-${SESSIONS.shopClaude}`,
  );
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await page.keyboard.press('t');
  await back.click();
  await expect(page.getByTestId('home-listbox')).toBeFocused();
});

test('a parked Claude waits for Resume, and opening the page attaches nothing', async ({ page }) => {
  await boot(page, 'linux', { home: true });
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { lifecycle: 'dormant', status: 'unknown', status_at_ms: Date.now() });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  await page.evaluate((id) => {
    const { ui } = window.__kelta!.stores;
    ui.view = 'overview';
    ui.page = { id, title: 'Parked' };
  }, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-resume')).toBeVisible();
  await expect(page.getByTestId('terminal-pane')).toHaveCount(0);
  expect(await attaches(page, SESSIONS.shopClaude)).toHaveLength(0);
  await page.keyboard.press('t');
  await expect(
    page.locator(`[data-testid="terminal-pane"][data-session-id="${SESSIONS.shopClaude}"]`),
  ).toBeVisible();
  await expect(page.getByTestId('session-page').locator('.xterm-helper-textarea').first()).toBeFocused();
});

test('search finds the terminal in place; revealing the session keeps the same view on its page', async ({
  page,
}) => {
  await boot(page);
  await plainPage(page, true);
  const text = page
    .getByTestId('session-centre')
    .locator(`[data-session-id="${SESSIONS.shopClaude}"] .xterm-rows`);
  await expect(text).toContainText('kelta mock session');
  await page.keyboard.press('t');
  await page.keyboard.press('Control+Shift+F');
  await expect(page.getByTestId('terminal-search')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('terminal-search')).toHaveCount(0);
  await expect(page.getByTestId('session-page').locator('.xterm-helper-textarea').first()).toBeFocused();
  const live = () => page.evaluate(() => window.__kelta!.stores.sessions.all.length);
  const before = await live();

  await dispatch(page, 'session.reveal', { session_id: SESSIONS.shopClaude });
  const pane = page.locator(
    `[data-testid="workspace"] [data-testid="terminal-pane"][data-session-id="${SESSIONS.shopClaude}"]`,
  );
  await expect(pane.locator('.xterm-rows')).toContainText('kelta mock session');
  expect(await live()).toBe(before);

  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await expect(text).toContainText('kelta mock session');
});
