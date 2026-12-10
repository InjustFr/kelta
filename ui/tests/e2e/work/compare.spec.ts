// Compare attempts (#673) on the IPC mock: a digit selects, only ⌘↩ keeps, U brings the others back.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, clippedText } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const attempts = (page: Page) => page.getByTestId('compare-attempt');

async function threeAttempts(page: Page): Promise<string> {
  await page.keyboard.press('Meta+N');
  await page.getByTestId('capture').getByText('Try 3 ways').click();
  await page.locator('#capture-project').selectOption('shop');
  await page.locator('#capture-text').focus();
  await page.keyboard.type('Speed up search');
  await page.keyboard.press('Meta+Enter');
  await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
  await page.keyboard.press('Escape');
  const group = await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const tried = new Set(mock.state.work.filter((w) => w.attempt).map((w) => w.id));
    for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude')) {
      const mine = !!s.work_item_id && tried.has(s.work_item_id);
      Object.assign(s, { status: mine ? 'waiting_user' : 'working', attention: 'none', exit_code: null });
      if (s.claude) s.claude.question = null;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
    return mock.state.work.find((w) => w.attempt?.n === 1)!.id;
  });
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  return group;
}

async function openCompare(page: Page): Promise<string> {
  const group = await threeAttempts(page);
  await expect(page.getByTestId('decision-panel')).toHaveAttribute('data-kind', 'keep');
  await page.waitForTimeout(300);
  await page.keyboard.press('1');
  await expect(page.getByTestId('compare')).toBeVisible();
  await expect(page.getByTestId('session-page')).toBeFocused();
  await expect(attempts(page)).toHaveCount(3);
  return group;
}

test.describe('compare attempts', () => {
  test.beforeEach(({ page }) => boot(page, 'macos'));

  test('the decision panel lists the keep-one decision', async ({ page }) => {
    const group = await threeAttempts(page);
    const panel = page.getByTestId('decision-panel');
    await expect(panel).toHaveAttribute('data-kind', 'keep');
    await expect(panel).toHaveAttribute('data-id', group);
    await expect(page.getByTestId('decision-question')).toHaveText('Keep one of 3 attempts');
  });

  test.describe('at 900x600', () => {
    test.use({ viewport: { width: 900, height: 600 } });

    test('each attempt shows its approach and stats with nothing cut; Enter opens one attempt full width', async ({
      page,
    }) => {
      await openCompare(page);
      for (const a of await attempts(page).all()) {
        await expect(a).toBeInViewport();
        await expect(a.getByText(/^\d+ files?$/)).toBeVisible();
        await expect(a.getByText('Tests', { exact: true })).toBeVisible();
      }
      expect(await clippedText(page, 'compare')).toEqual([]);
      expect(await clippedText(page, 'session-page')).toEqual([]);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('heading', { name: 'Attempt 1' })).toBeVisible();
      await expect(attempts(page)).toHaveCount(0);
      await expect(page.getByTestId('session-left')).toBeHidden();
      const centre = (await page.getByTestId('session-centre').boundingBox())!;
      const pageBox = (await page.getByTestId('session-page').boundingBox())!;
      expect(Math.abs(centre.width - pageBox.width)).toBeLessThanOrEqual(1);
    });
  });

  test.describe('at 1100x720', () => {
    test.use({ viewport: { width: 1100, height: 720 } });

    test('the footer fits and shows the ⌘↩ hint', async ({ page }) => {
      await openCompare(page);
      const footer = page.getByTestId('key-footer');
      expect(
        await footer.evaluate(
          (e) =>
            e.scrollWidth <= e.clientWidth &&
            e.scrollHeight <= e.clientHeight &&
            e.getBoundingClientRect().right <= window.innerWidth,
        ),
      ).toBe(true);
      await expect(footer.getByText('Keep the selected attempt')).toBeInViewport({ ratio: 1 });
    });
  });

  test('⌘., R and T act on no attempt; the rail shows no Ship', async ({ page }) => {
    await openCompare(page);
    await page.keyboard.press('Meta+Period');
    await expect(page.getByTestId('toasts')).toContainText('Focus a running session to stop it');
    expect(await callsOf(page, 'session_stop')).toHaveLength(0);
    await page.keyboard.press('r');
    await expect(page.getByTestId('claude-reply')).toHaveCount(0);
    await expect(page.getByTestId('session-page')).toBeFocused();
    await page.keyboard.press('t');
    await expect(page.getByTestId('compare')).toBeVisible();
    await expect(page.getByTestId('session-left')).toBeHidden();
    await expect(page.getByTestId('story-pr-ship')).toHaveCount(0);
  });

  test('Back from a diff refocuses the page and → moves the ring', async ({ page }) => {
    await openCompare(page);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Attempt 1' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to the attempts' }).click();
    await expect(page.getByTestId('session-page')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(attempts(page).nth(1)).toHaveClass(/\bfocus\b/);
  });

  test('Esc in a diff shows the columns with the ring kept; a second Esc goes Home', async ({ page }) => {
    await openCompare(page);
    await page.keyboard.press('2');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Attempt 2' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(attempts(page)).toHaveCount(3);
    await expect(attempts(page).nth(1)).toHaveAttribute('data-selected', 'true');
    await expect(attempts(page).nth(1)).toHaveClass(/\bfocus\b/);
    await expect(page.getByTestId('session-page')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-listbox')).toBeFocused();
  });

  test('3 then ↩ opens attempt 3', async ({ page }) => {
    await openCompare(page);
    await page.keyboard.press('3');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { name: 'Attempt 3' })).toBeVisible();
  });

  test('select 2, ←, D shows attempt 1 against attempt 2 in the centre; Esc goes back', async ({ page }) => {
    await openCompare(page);
    const first = await attempts(page).nth(0).getAttribute('data-id');
    const second = await attempts(page).nth(1).getAttribute('data-id');
    await page.keyboard.press('2');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('d');
    await expect(page.getByRole('heading', { name: 'Attempt 1 against attempt 2' })).toBeVisible();
    await expect(page.getByTestId('compare').getByTestId('diff-view')).toContainText('in 2 files');
    await expect
      .poll(async () => (await callsOf(page, 'work_diff_text')).map((c) => c.args))
      .toContainEqual({ id: first, against: second });
    expect(await callsOf(page, 'work_diff')).toHaveLength(0);
    await page.keyboard.press('Escape');
    await expect(attempts(page)).toHaveCount(3);
    await expect(page.getByTestId('session-page')).toBeFocused();
  });

  test('each attempt shows its lines, how long it took and the file count of its diff; the map names each outcome', async ({
    page,
  }) => {
    await openCompare(page);
    await page.evaluate(() => {
      const mock = window.__keltaMock!;
      const now = Date.now();
      for (const s of mock.state.sessions) {
        const n = mock.state.work.find((w) => w.id === s.work_item_id)?.attempt?.n;
        if (!n || !s.claude) continue;
        Object.assign(s, { created_at: new Date(now - n * 5 * 60_000).toISOString(), status_at_ms: now });
        s.claude.usage = {
          context_pct: null,
          cost_usd: 0,
          lines_added: 10 * n,
          lines_removed: n,
          five_hour: null,
          seven_day: null,
          unsaved_usd: 0,
        };
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      }
    });
    for (const i of [0, 1, 2]) {
      const n = i + 1;
      await expect(attempts(page).nth(i).getByTestId('compare-size')).toHaveText(
        `+${10 * n} −${n} · Took ${5 * n} min`,
      );
      await expect(attempts(page).nth(i).getByText('3 files', { exact: true })).toBeVisible();
    }
    await expect(page.getByTestId('compare-map').locator('text')).toHaveText([
      /^1 Your turn$/,
      /^2 Your turn$/,
      /^3 Your turn$/,
    ]);
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('diff-view')).toContainText('in 3 files');
  });

  test('an attempt with an empty diff shows no file count', async ({ page }) => {
    await page.evaluate(() => void (window.__keltaMock!.state.diffText = []));
    await openCompare(page);
    await expect.poll(() => callsOf(page, 'work_diff_text').then((c) => c.length)).toBeGreaterThanOrEqual(3);
    await expect(
      attempts(page)
        .first()
        .getByText(/^\d+ files?$/),
    ).toHaveCount(0);
  });

  test('a digit alone drops nothing', async ({ page }) => {
    await openCompare(page);
    await page.keyboard.press('2');
    await page.keyboard.press('3');
    await expect(attempts(page).nth(2)).toHaveAttribute('data-selected', 'true');
    await expect(attempts(page)).toHaveCount(3);
    expect(await callsOf(page, 'work_attempt_keep')).toHaveLength(0);
  });

  test('2 then ⌘↩ keeps attempt 2; the toast offers U; U brings back 3 attempts', async ({ page }) => {
    const group = await openCompare(page);
    const second = await attempts(page).nth(1).getAttribute('data-id');
    await page.keyboard.press('2');
    await page.keyboard.press('Meta+Enter');
    await expect.poll(() => callsOf(page, 'work_attempt_keep')).toHaveLength(1);
    expect((await callsOf(page, 'work_attempt_keep'))[0]!.args).toEqual({ id: second });
    await expect(page.getByTestId('session-page')).toHaveCount(0);
    await expect(page.getByTestId('toasts')).toContainText('Kept attempt 2');
    await expect(page.getByTestId('toasts')).toContainText('Undo');
    const lane = page.locator(`[data-id="${group}"] [data-testid="line-track"] .attempt`);
    await expect(lane).toHaveCount(0);
    await page.keyboard.press('u');
    await expect.poll(() => callsOf(page, 'work_attempts_undo')).toHaveLength(1);
    expect((await callsOf(page, 'work_attempts_undo'))[0]!.args).toEqual({ group });
    await expect(lane).toHaveCount(3);
  });
});
