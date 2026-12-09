// MCP `ask` (#356) on the IPC mock: the question's options as buttons on the ticket row, in Now and
// in the answer panel; the Tickets list shows the question above them, the ticket detail its body too (#375); a button types the option and Enter; a prompt open in the session disables them; typing
// in the terminal clears the question too; long options wrap one per row and a multi-line question keeps its lines (#645).
import { expect, test, type Locator, type Page } from '@playwright/test';

import { boot, callsOf, dispatch, SESSIONS, withTracker } from '../shell/helpers';

test.beforeEach(({ page }) => withTracker(page));

const SID = SESSIONS.shopClaude;

async function ask(
  page: Page,
  status = 'working',
  question = 'Which candidate?',
  options = ['Alpha', 'Beta', 'Gamma'],
): Promise<void> {
  await page.evaluate(
    ([id, status, question, options]) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      s.status = status as typeof s.status;
      s.claude!.question = {
        question,
        options: [...options],
        body_html: '<p>Three <strong>candidates</strong></p>',
      };
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    },
    [SID, status, question, options] as const,
  );
}

// ~296 characters each: before #645 the buttons were one line, cut at the panel edge.
const LONG = Array.from(
  { length: 8 },
  (_, i) => `Option ${i + 1}: ${'a long candidate answer that keeps going '.repeat(7).trim()}`,
);

/** Each option is shown whole: full label, no horizontal clip, inside the answer panel, fully in view once scrolled to. */
async function expectWhole(scope: Locator): Promise<void> {
  await expect(scope.locator('[data-testid="ask"] .label')).toHaveText(LONG);
  const panel = scope.getByTestId('claude-answer');
  const clipped = await panel.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return [...el.querySelectorAll('[data-testid="ask"] button')].filter((b) => {
      const r = b.getBoundingClientRect();
      return (
        r.left < box.left - 1 ||
        r.right > box.right + 1 ||
        b.scrollWidth > b.clientWidth + 1 ||
        b.scrollHeight > b.clientHeight + 1
      );
    }).length;
  });
  expect(clipped).toBe(0);
  for (const b of await panel.locator('[data-testid="ask"] button').all()) {
    await b.scrollIntoViewIfNeeded();
    await expect(b).toBeInViewport({ ratio: 0.95 });
  }
}

const writes = (page: Page) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === SID)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

test('Now and the ticket row show the options; a button answers and clears the question', async ({
  page,
}) => {
  await boot(page);
  await ask(page);

  await dispatch(page, 'inbox.open');
  // The row's bar (the selected row's brief has its own, #414).
  const bar = page.locator(`.askline [data-testid="ask"][data-session-id="${SID}"]`);
  await expect(bar.getByRole('button')).toHaveText(['Alpha', 'Beta', 'Gamma']);
  await expect(page.locator('[data-row="w:0199a6b2-0000-7000-8000-00000000a001"]')).toContainText(
    'Which candidate?',
  );

  // A permission prompt in the same session: Enter would answer it, so the buttons wait.
  await ask(page, 'needs_input');
  for (const b of await bar.getByRole('button').all()) await expect(b).toBeDisabled();
  await ask(page, 'working');
  await expect(bar.getByRole('button', { name: 'Beta' })).toBeEnabled();

  await dispatch(page, 'tickets.open', { project_id: 'shop' });
  await page.getByRole('tab', { name: 'List' }).click();
  await expect(page.locator('[data-key="jira-acme:SHOP-142"]')).toBeVisible();
  const row = page.locator(`.ask-line [data-testid="ask"][data-session-id="${SID}"]`);
  await expect(row.getByRole('button')).toHaveText(['Alpha', 'Beta', 'Gamma']);
  await expect(page.locator('.ask-q')).toHaveText('Which candidate?');
  await page.locator('[data-key="jira-acme:SHOP-142"] .k-row-key').click();
  const detail = page.getByTestId('ticket-detail').getByTestId('ask');
  await expect(detail).toContainText('Which candidate?');
  await expect(detail).toContainText('Three candidates');
  await expect(detail.getByRole('button')).toHaveText(['Alpha', 'Beta', 'Gamma']);
  await row.getByRole('button', { name: 'Beta' }).click();
  await expect.poll(() => writes(page)).toEqual(['\x1b[200~Beta\x1b[201~', '\r']);
  await expect(page.getByTestId('ask')).toHaveCount(0);
});

test('typing in the terminal clears the question', async ({ page }) => {
  await boot(page);
  await ask(page);
  await dispatch(page, 'session.reveal', { session_id: SID });
  const term = page.locator(
    `[data-testid="pane"][data-focused="true"] [data-session-id="${SID}"] .xterm-helper-textarea`,
  );
  await term.focus();
  await page.keyboard.type('x');
  await expect
    .poll(() => page.evaluate((id) => window.__kelta!.stores.sessions.get(id)?.claude?.question ?? null, SID))
    .toBeNull();
});

test('the Queue brief answers the question with 1 and the row leaves Your move (#414)', async ({ page }) => {
  // The retry-queue spike's Claude asks (live, hooks on, inside its `ask` call).
  const spikeClaude = '0199a6b2-0000-7000-8000-000000000012';
  const row = '[data-row="w:0199a6b2-0000-7000-8000-00000000a005"]';
  await page.setViewportSize({ width: 1280, height: 1200 });
  await boot(page);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { lifecycle: 'live', status: 'working' });
    s.claude!.question = {
      question: 'Keep 3 tries?',
      options: ['Keep 3', 'Make it configurable'],
      body_html: '<p>The <strong>backoff</strong> constant</p>',
    };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, spikeClaude);
  await page.keyboard.press('Control+Alt+Shift+Digit0');
  const now = page.getByTestId('inbox-pane');
  await expect(now.locator(`.row.yours${row}`)).toBeVisible();
  await now.locator(row).click();
  const ask = page.getByTestId('now-brief').getByTestId('ask');
  await expect(ask).toContainText('backoff constant');
  await expect(ask.getByRole('button', { name: 'Keep 3' })).toHaveAttribute('title', '1'); // the key is in the tooltip

  await page.keyboard.press('1');
  await expect
    .poll(() =>
      callsOf(page, 'session_write').then((calls) =>
        calls
          .filter((c) => c.args?.id === spikeClaude)
          .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
      ),
    )
    .toEqual(['\x1b[200~Keep 3\x1b[201~', '\r']);
  await expect(now.locator(`.row.claude${row}`)).toBeVisible();
});

for (const [width, height] of [
  [900, 600],
  [1440, 900],
] as const) {
  test(`long options wrap whole in the Overview detail and the pane strip at ${width}x${height} (#645)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    await ask(page, 'working', 'Which one?', LONG);
    await page.getByTestId('header-home').click();
    await page.locator(`[data-testid="overview-row"][data-id="${SID}"]`).click();
    const detail = page.getByTestId('overview-detail');
    await expect(detail).toHaveAttribute('data-id', SID);
    await expectWhole(detail);

    await dispatch(page, 'session.reveal', { session_id: SID });
    const strip = page
      .locator(`[data-testid="terminal-pane"][data-session-id="${SID}"]`)
      .getByTestId('needs-strip');
    await expectWhole(strip);
  });
}

test('a 3-line question keeps its lines (#645)', async ({ page }) => {
  await boot(page);
  await ask(page, 'working', 'First line\nSecond line\nThird line');
  await dispatch(page, 'session.reveal', { session_id: SID });
  const q = page
    .locator(`[data-testid="terminal-pane"][data-session-id="${SID}"]`)
    .getByTestId('needs-strip')
    .locator('[data-testid="ask"] .q');
  expect(await q.innerText()).toBe('First line\nSecond line\nThird line');
});
