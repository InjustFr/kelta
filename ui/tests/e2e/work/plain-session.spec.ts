// The plain session page (#902): Write to Claude with Send note, Redirect and Pause, a right column, the idle panel.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, cssColor, dispatch, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const writes = (page: Page, id: string) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === id)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

async function plainPage(page: Page): Promise<void> {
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
