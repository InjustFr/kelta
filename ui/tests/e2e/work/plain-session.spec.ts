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

for (const scheme of ['light', 'dark'] as const) {
  test(`${scheme}: R focuses the field, Enter sends a note, Shift+P pauses, the idle panel offers Continue`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await boot(page);
    await plainPage(page);
    const field = page.getByRole('textbox', { name: 'Write to Claude' });
    await expect(page.getByRole('complementary', { name: 'About this session' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Redirect' })).toBeVisible();
    await page.keyboard.press('r');
    await expect(field).toBeFocused();
    await page.keyboard.type('look at auth');
    await page.keyboard.press('Enter');
    await expect
      .poll(() => writes(page, SESSIONS.shopClaude))
      .toEqual(['\x1b[200~look at auth\x1b[201~', '\r']);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('session-page')).toBeFocused();
    await page.keyboard.press('Shift+P');
    await expect.poll(() => writes(page, SESSIONS.shopClaude).then((w) => w.slice(2))).toEqual(['\x1b']);
    await expect(page.getByTestId('session-turn-heading')).toHaveText('Paused');
    await expect(page.getByTestId('claude-reply')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Continue' })).toBeVisible();
    await expect(page.getByTestId('session-turn-heading')).toHaveCSS(
      'color',
      await cssColor(page, 'var(--ink-1)'),
    );
  });
}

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
