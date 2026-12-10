import { expect, test, type Page } from '@playwright/test';

import { boot, dispatch, hostClaude, SESSIONS } from '../shell/helpers';

const rowOf = (p: Page, id: string) => p.locator(`[data-testid="home-row"][data-id="${id}"]`);

async function openPage(page: Page, id: string): Promise<void> {
  if (id === SESSIONS.shopClaude) await hostClaude(page);
  await dispatch(page, 'overview.open');
  await rowOf(page, id).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
}

test('the page root takes focus by keyboard without a ring; Tab to a control shows the 2px ring (#783)', async ({
  page,
}) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const root = page.getByTestId('session-page');
  expect(await root.evaluate((e) => e.matches(':focus-visible'))).toBe(true);
  await expect(root).toHaveCSS('outline-style', 'none');
  await expect(root).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Tab');
  await expect(root).not.toBeFocused();
  const focused = page.locator(':focus');
  await expect(focused).toHaveCSS('outline-style', 'solid');
  await expect(focused).toHaveCSS('outline-width', '2px');
});

const FIRST = 'Rate limiting is in';
const LAST = 'Should I rewrite the rate limit section of the API docs too?';
const LONG = [
  `${FIRST}: a token bucket per client IP, refilled every second, with a 429 and a Retry-After header once it runs dry.`,
  'I covered the burst case and the refill edge in rate_limit_test.rs, and the login handler now returns the header on every rejected attempt.',
  'The middleware sits before the session lookup, so a flood of bad passwords never reaches the database.',
  'The API docs still describe the old fixed window of ten attempts a minute, because it predates this change.',
  LAST,
].join('\n\n');

const WORDS = 150;

const said = (page: Page, phrase: string, inside: 'box' | 'centre') =>
  page.getByTestId('session-said').evaluate(
    (box, [p, within]) => {
      const node = box.querySelector('p')!.firstChild as Text;
      const at = node.data.indexOf(p);
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + p.length);
      const r = range.getBoundingClientRect();
      const b = box.getBoundingClientRect();
      const c = document.querySelector('[data-testid="session-centre"]')!.getBoundingClientRect();
      const top = within === 'box' ? b.top : Math.max(b.top, c.top);
      const bottom = within === 'box' ? b.bottom : Math.min(b.bottom, c.bottom);
      return r.height > 0 && r.top >= top - 0.5 && r.bottom <= bottom + 0.5;
    },
    [phrase, inside],
  );

async function ask(page: Page, message = LONG): Promise<void> {
  await hostClaude(page);
  await page.evaluate(
    ([id, long]) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      const w = mock.state.work.find((x) => x.session_ids.includes(id))!;
      w.claude_message = long;
      mock.emit({ type: 'work.updated', work: structuredClone(w) });
      Object.assign(s, { status: 'done', attention: 'done' });
      s.claude!.preview = long.slice(0, 200) + '…';
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
      mock.state.workflowRuns = [];
      window.__kelta!.stores.workflowRuns.list = [];
    },
    [SESSIONS.shopClaude, message],
  );
  await dispatch(page, 'overview.open');
  await rowOf(page, SESSIONS.shopClaude).click();
  await page.keyboard.press('Enter');
}

for (const width of [900, 1100, 1440]) {
  test(`at ${width}x720 a long Your turn message keeps its last sentence and opens in full by keyboard`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 720 });
    await boot(page);
    await ask(page);
    await expect(page.getByTestId('claude-reply')).toBeFocused();
    expect(await said(page, LAST, 'centre')).toBe(true);
    expect(await said(page, FIRST, 'box')).toBe(false);
    await page.keyboard.press('Shift+Tab');
    const more = page.getByRole('button', { name: 'Show the full message' });
    await expect(more).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('session-said')).not.toHaveClass(/clamped/);
    await expect(page.getByRole('button', { name: 'Show less' })).toBeFocused();
    expect(await said(page, FIRST, 'box')).toBe(true);
    expect(await said(page, LAST, 'box')).toBe(true);
  });
}

test('narrowing the window offers the full message once the text no longer fits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 720 });
  await boot(page);
  await ask(page, `${'word '.repeat(WORDS)}${LAST}`);
  const more = page.getByRole('button', { name: 'Show the full message' });
  await expect(page.getByTestId('session-said')).toBeVisible();
  await expect(more).toHaveCount(0);
  await page.setViewportSize({ width: 640, height: 720 });
  await expect(more).toBeVisible();
});

test("a finished session page shows Claude's last message", async ({ page }) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.evaluate(
    ([id, long]) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      const w = mock.state.work.find((x) => x.session_ids.includes(id))!;
      w.claude_message = long;
      mock.emit({ type: 'work.updated', work: structuredClone(w) });
      Object.assign(s, { lifecycle: 'exited', status: 'exited', exit_code: 0, status_at_ms: Date.now() });
      s.claude!.preview = long.slice(0, 200) + '…';
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
      mock.state.workflowRuns = [];
      window.__kelta!.stores.workflowRuns.list = [];
    },
    [SESSIONS.shopClaude, LONG],
  );
  await expect(page.getByTestId('session-status')).not.toContainText('Finished');
  await expect(page.getByTestId('session-said')).toContainText(LAST);
  await expect(page.getByTestId('claude-reply')).toHaveCount(0);
});

test('at 1440 the station notes show without hovering', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.mouse.move(1, 1);
  const now = page.locator('[data-testid="strip-map"] li[aria-current="step"]');
  await expect(now.locator('.note')).toBeVisible();
  await expect(now.locator('.note')).toContainText('Since');
  await expect(now.locator('.tip')).toBeHidden();
  await expect(page.locator('[data-testid="strip-map"] li[data-state="ahead"] .note')).toHaveCount(0);
});

test('at 1100 the station notes truncate without overlapping', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const notes = await page.locator('[data-testid="strip-map"] li').evaluateAll((lis) =>
    lis.flatMap((li) => {
      const n = li.querySelector('.note');
      if (!n) return [];
      const { left, right } = n.getBoundingClientRect();
      const box = li.getBoundingClientRect();
      return [{ left, right, from: box.left, to: box.right, ellipsis: getComputedStyle(n).textOverflow }];
    }),
  );
  expect(notes.length).toBeGreaterThan(1);
  notes.forEach((n, i) => {
    expect(n.ellipsis).toBe('ellipsis');
    expect(n.left).toBeGreaterThanOrEqual(n.from - 0.5);
    expect(n.right).toBeLessThanOrEqual(n.to + 0.5);
    if (i) expect(n.left).toBeGreaterThanOrEqual(notes[i - 1].right - 0.5);
  });
});
