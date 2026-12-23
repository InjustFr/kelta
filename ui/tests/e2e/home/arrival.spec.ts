import { expect, test, type Page } from '@playwright/test';

import { boot, dispatch, hostClaude, SESSIONS, yourTurn } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const REVIEW = '0199a6b2-0000-7000-8000-000000000008';

async function quiet(page: Page): Promise<void> {
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude')) {
      Object.assign(s, { status: 'working', attention: 'none', exit_code: null });
      if (s.claude) s.claude.question = null;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
    window.__kelta!.stores.sessions.outside = {};
  });
}

async function ask(page: Page, id: string, question: string, options: string[]): Promise<void> {
  await page.evaluate(
    ([id, question, options]) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      s.status_at_ms = Date.now();
      s.claude!.question = { question: question as string, options: options as string[], body_html: null };
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    },
    [id, question, options] as const,
  );
}

async function openPage(page: Page, id: string): Promise<void> {
  if (id === SESSIONS.shopClaude) await hostClaude(page);
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${id}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
}

test('a question raised on a session page: amber Home count, one toast whose Open shows it, answering clears the count', async ({
  page,
}) => {
  await boot(page);
  await quiet(page);
  await openPage(page, SESSIONS.shopClaude);
  const count = page.getByTestId('header-home-count');
  await expect(count).toHaveCount(0);

  await ask(page, REVIEW, 'Use Redis or in-memory?', ['Redis', 'In-memory']);
  await expect(count).toHaveText('1');
  const amber = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--signal-text)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(count).toHaveCSS('color', amber);

  const toast = page.getByTestId('toasts').locator('.k-toast', { hasText: 'Needs you:' });
  await expect(toast).toHaveCount(1);
  await toast.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(count).toHaveText('1');
  await expect(page.getByTestId('session-page')).toBeFocused();

  const reply = page.getByTestId('claude-reply');
  await reply.fill('Redis');
  await reply.press('Enter');
  await expect(count).toHaveCount(0);
});

test('X on a toast leaves focus on the element that had it', async ({ page }) => {
  await boot(page);
  await quiet(page);
  await openPage(page, SESSIONS.shopClaude);
  await ask(page, REVIEW, 'Use Redis or in-memory?', ['Redis', 'In-memory']);
  const toast = page.getByTestId('toasts').locator('.k-toast', { hasText: 'Needs you:' });
  await expect(toast).toHaveCount(1);
  await toast.getByRole('button', { name: 'Dismiss' }).click();
  await expect(toast).toHaveCount(0);
  await expect(page.getByTestId('session-page')).toBeFocused();
});

test('an arrival toast under a newer undo toast: each shows its key, Ctrl+Shift+O opens the arrival, U undoes (#816)', async ({
  page,
}) => {
  await boot(page);
  await quiet(page);
  await openPage(page, SESSIONS.shopClaude);
  await ask(page, REVIEW, 'Use Redis or in-memory?', ['Redis', 'In-memory']);
  const arrival = page.getByTestId('toasts').locator('.k-toast', { hasText: 'Needs you:' });
  await expect(arrival).toHaveCount(1);
  await page.evaluate(() =>
    window.__kelta!.stores.toasts.undoable('Dropped #138', () => {
      document.body.dataset.undone = '1';
    }),
  );
  const undo = page.getByTestId('toasts').locator('.k-toast', { hasText: 'Dropped #138' });
  await expect(arrival.locator('.key')).toHaveText('Ctrl+Shift+O');
  await expect(undo.locator('.key')).toHaveText('U');
  await page.keyboard.press('Control+Shift+O');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(arrival).toHaveCount(0);
  await expect(undo).toHaveCount(1);
  await page.keyboard.press('u');
  await expect(page.locator('body')).toHaveAttribute('data-undone', '1');
  await expect(undo).toHaveCount(0);
});

test('Space on a session page opens the next decision and the footer shows it', async ({ page }) => {
  await boot(page);
  await quiet(page);
  await ask(page, REVIEW, 'Second?', ['Gamma', 'Delta']);
  await openPage(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('key-footer')).toContainText('Next decision');
  await page.keyboard.press('Space');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(page.getByTestId('key-footer')).not.toContainText('Next decision');
});

test('a question raised on the Home list shows no count and no toast', async ({ page }) => {
  await boot(page);
  await quiet(page);
  await dispatch(page, 'overview.open');
  await ask(page, REVIEW, 'Second?', ['Gamma', 'Delta']);
  await expect(page.getByTestId('header-home-count')).toHaveCount(0);
  await expect(page.getByTestId('toasts').locator('.k-toast', { hasText: 'Needs you:' })).toHaveCount(0);
});

test('a question raised on the Home list is heard in the live region', async ({ page }) => {
  await boot(page);
  await quiet(page);
  await dispatch(page, 'overview.open');
  const heard = page.getByTestId('home-announce');
  await expect(heard).toHaveAttribute('aria-live', 'polite');
  await ask(page, REVIEW, 'Use Redis or in-memory?', ['Redis', 'In-memory']);
  await expect(heard).toContainText('Needs you: Use Redis or in-memory?');
});

test('a plain row going idle after its answer is not announced', async ({ page }) => {
  await boot(page);
  await quiet(page);
  await dispatch(page, 'overview.open');
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'done', attention: 'done', status_at_ms: Date.now() });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  await expect(page.getByTestId('home-row').filter({ hasText: 'Rate-limit login attempts' })).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByTestId('home-announce')).toHaveText('');
});

test('the same row asking twice is heard both times', async ({ page }) => {
  await boot(page);
  await quiet(page);
  await dispatch(page, 'overview.open');
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="home-announce"]')!;
    const log: string[] = [];
    (window as unknown as { __said: string[] }).__said = log;
    new MutationObserver(() => el.textContent && log.push(el.textContent)).observe(el, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  });
  const flip = (status: string, attention: string) =>
    page.evaluate(
      ([id, st, at]) => {
        const mock = window.__keltaMock!;
        const s = mock.state.sessions.find((x) => x.id === id)!;
        Object.assign(s, { status: st, attention: at, status_at_ms: Date.now() });
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      },
      [SESSIONS.shopClaude, status, attention] as const,
    );
  const said = () => page.evaluate(() => (window as unknown as { __said: string[] }).__said);
  await flip('needs_input', 'needs_input');
  await expect.poll(async () => (await said()).length).toBe(1);
  await flip('working', 'none');
  await page.waitForTimeout(2200);
  await flip('needs_input', 'needs_input');
  await expect.poll(async () => (await said()).length).toBe(2);
  const [first, second] = await said();
  expect(first).toBe(second);
});

test('a reply typed on one session page never follows an arrival toast Open to another session', async ({
  page,
}) => {
  await boot(page);
  await quiet(page);
  await openPage(page, SESSIONS.shopClaude);
  await yourTurn(page);
  await page.getByTestId('claude-reply').fill('text for shop');
  await ask(page, REVIEW, 'Use Redis or in-memory?', ['Redis', 'In-memory']);
  const toast = page.getByTestId('toasts').locator('.k-toast', { hasText: 'Needs you:' });
  await toast.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(page.getByTestId('claude-reply')).toHaveValue('');
  await expect(page.getByTestId('session-page')).toBeFocused();
});

test('focus in the reply field moves to the page root when an arrival toast Open shows another session', async ({
  page,
}) => {
  await boot(page);
  await quiet(page);
  await openPage(page, SESSIONS.shopClaude);
  await yourTurn(page);
  await page.getByTestId('claude-reply').focus();
  await ask(page, REVIEW, 'Use Redis or in-memory?', ['Redis', 'In-memory']);
  const toast = page.getByTestId('toasts').locator('.k-toast', { hasText: 'Needs you:' });
  await toast.getByRole('button', { name: 'Open' }).click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(page.getByTestId('session-page')).toBeFocused();
  await ask(page, SESSIONS.shopClaude, 'Second?', ['Gamma', 'Delta']);
  await page.keyboard.press('Space');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
});

test('the retry quote of a failed session never follows the next decision to another session', async ({
  page,
}) => {
  await boot(page);
  await quiet(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.evaluate(
    ([a, b]) => {
      const mock = window.__keltaMock!;
      for (const id of [a, b]) {
        const s = mock.state.sessions.find((x) => x.id === id)!;
        Object.assign(s, { status: 'exited', exit_code: 1 });
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      }
    },
    [SESSIONS.shopClaude, REVIEW] as const,
  );
  await page.keyboard.press('1');
  await expect(page.getByTestId('claude-reply')).toHaveValue(/This failed/);
  await page.getByTestId('session-page').focus();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(page.getByTestId('claude-reply')).toHaveCount(0);
});
