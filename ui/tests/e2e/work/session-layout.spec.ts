// Session page layout (#721): no empty right column, the 1280 breakpoint, toasts under the header.
import { expect, test, type Page } from '@playwright/test';

import { boot, clippedText, dispatch, SESSIONS } from '../shell/helpers';

const RUN = 'wf_f6a7b8c9';

async function open(page: Page, id: string): Promise<void> {
  await dispatch(page, 'overview.open');
  await page.getByTestId('home-listbox').locator(`[data-id="${id}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeVisible();
}

async function failedTail(page: Page): Promise<void> {
  await page.evaluate((id) => {
    window.__keltaMock!.state.tails[id] = [
      'running 24 tests',
      'test cart::total ... ok',
      'test cart::tax ... ok',
      'test coupon::valid ... ok',
      'test coupon::expired ... FAILED',
      'test coupon::unknown ... FAILED',
      '',
      'failures:',
      "thread 'coupon::expired' panicked at src/coupon.rs:41:9:",
      'assertion failed: code.is_valid()',
      'test result: FAILED. 22 passed; 2 failed',
      'error: test failed, to rerun pass `--lib`',
    ].join('\n');
  }, SESSIONS.shopClaude);
}

async function yourTurn(page: Page): Promise<void> {
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'done', attention: 'done' });
    s.claude!.preview = 'Done: token bucket and 429. Should I update the API docs too?';
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  }, SESSIONS.shopClaude);
}

async function inReview(page: Page): Promise<void> {
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    const w = mock.state.work.find((x) => x.id === s.work_item_id)!;
    Object.assign(w, {
      state: { kind: 'pr_open', detail: null },
      pr_url: 'https://github.com/acme/shop-api/pull/100',
      auto_finish: true,
    });
    mock.emit({ type: 'work.updated', work: structuredClone(w) });
  }, SESSIONS.shopClaude);
}

const PAGES: Record<string, [string, (page: Page) => Promise<void>]> = {
  Working: [SESSIONS.shopClaude, async () => {}],
  'Your turn': [SESSIONS.shopClaude, yourTurn],
  Failed: [RUN, failedTail],
};

test('at 900x600 a failed run shows Retry and Open terminal unscrolled, and the log is not cut sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await boot(page);
  await failedTail(page);
  await open(page, RUN);
  await expect(page.getByTestId('failed-retry')).toBeInViewport({ ratio: 1 });
  await expect(page.getByTestId('failed-terminal')).toBeInViewport({ ratio: 1 });
  expect(await page.getByTestId('session-centre').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

test('at 900x600 the steer box shows its whole placeholder', async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 600 });
  await boot(page);
  await open(page, SESSIONS.shopClaude);
  const reply = page.getByTestId('steer-field');
  await expect(reply).toHaveAttribute('placeholder', 'Write to Claude while it works');
  expect(
    await reply.evaluate((e: HTMLTextAreaElement) => {
      const s = getComputedStyle(e);
      const c = document.createElement('canvas').getContext('2d')!;
      c.font = s.font;
      return (
        c.measureText(e.placeholder).width <=
        e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
      );
    }),
  ).toBe(true);
});

for (const width of [1100, 1440]) {
  for (const [name, [id, setup]] of Object.entries(PAGES)) {
    test(`at ${width} the ${name} page has no empty column`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await boot(page);
      await setup(page);
      await open(page, id);
      await expect(page.getByTestId('session-ship')).toHaveCount(0);
      const aside = page.getByTestId('run-aside').or(page.getByTestId('session-aside'));
      const last = (await aside.count()) ? aside : page.getByTestId('session-centre');
      const c = (await last.boundingBox())!;
      const p = (await page.getByTestId('session-page').boundingBox())!;
      expect(Math.abs(c.x + c.width - (p.x + p.width))).toBeLessThanOrEqual(1);
    });
  }
}

test('at 1440 Review keeps the ship panel in the right column; at 1100 it moves under the centre', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await inReview(page);
  await open(page, SESSIONS.shopClaude);
  const ship = page.getByTestId('session-ship');
  const centre = page.getByTestId('session-centre');
  await expect(ship.getByTestId('ship-decision')).toBeVisible();
  expect(Math.round((await ship.boundingBox())!.width)).toBe(340);
  const c = (await centre.boundingBox())!;
  expect(c.x + c.width).toBeLessThanOrEqual((await ship.boundingBox())!.x);
  await page.setViewportSize({ width: 1100, height: 900 });
  await expect
    .poll(async () => {
      const s = (await ship.boundingBox())!;
      const m = (await centre.boundingBox())!;
      return Math.abs(s.x - m.x) <= 1 && s.y >= m.y + m.height - 1;
    })
    .toBe(true);
});

test('a toast never covers the header actions', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await failedTail(page);
  await open(page, RUN);
  await page.evaluate(() =>
    window.__kelta!.stores.toasts.error('A long error that would sit over the header actions'),
  );
  const toast = page.getByTestId('toasts').locator('.k-toast');
  await expect(toast).toHaveCount(1);
  await page.getByTestId('session-terminal').click({ trial: true });
  const header = (await page.getByTestId('session-header').boundingBox())!;
  expect((await toast.boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height);
});

for (const [width, height] of [
  [900, 600],
  [1000, 700],
] as const) {
  test(`at ${width}x${height} the strip is one 40px row naming the last passed, current and next stations; the left column is tabs above the centre`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    await open(page, SESSIONS.shopClaude);
    const strip = page.getByTestId('strip-map');
    expect((await strip.boundingBox())!.height).toBe(40);
    await expect(strip.locator('li[aria-current="step"] .name')).toBeVisible();
    const named = await strip
      .locator('li .name')
      .evaluateAll((l) => l.filter((e) => getComputedStyle(e).visibility === 'visible').length);
    expect(named).toBeLessThanOrEqual(3);
    expect(await strip.locator('li').count()).toBeGreaterThan(named);
    await expect(page.getByTestId('session-left')).toBeHidden();
    await page.getByRole('tab', { name: 'Log' }).click();
    await expect(page.getByTestId('session-left')).toBeVisible();
    await expect(page.getByTestId('session-centre')).toBeHidden();
    await page.getByRole('tab', { name: 'Session' }).click();
    await expect(page.getByTestId('steer-field')).toBeVisible();
    expect(await clippedText(page, 'session-page')).toEqual([]);
  });
}

test('at 1440x680 the session page keeps its left column beside the centre, no tabs, and a 40px strip naming every station', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 680 });
  await boot(page);
  await open(page, SESSIONS.shopClaude);
  const strip = page.getByTestId('strip-map');
  expect((await strip.boundingBox())!.height).toBe(40);
  await expect(page.getByTestId('session-page').getByRole('tablist')).toHaveCount(0);
  const left = page.getByTestId('session-left');
  const centre = page.getByTestId('session-centre');
  await expect(left).toBeVisible();
  await expect(centre).toBeVisible();
  const l = (await left.boundingBox())!;
  const c = (await centre.boundingBox())!;
  expect(l.x + l.width).toBeLessThanOrEqual(c.x + 1);
  expect(Math.abs(l.y - c.y)).toBeLessThanOrEqual(1);
  expect(Math.round(l.width)).toBe(316);
  const named = await strip
    .locator('li .name')
    .evaluateAll((n) => n.filter((e) => getComputedStyle(e).visibility === 'visible').length);
  expect(named).toBe(await strip.locator('li').count());
  expect(await clippedText(page, 'session-page')).toEqual([]);
});

test('at 1440x680 Review keeps the left column; the ship panel is a 56px bar under the centre', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 680 });
  await boot(page);
  await inReview(page);
  await open(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-left')).toBeVisible();
  const ship = page.getByTestId('session-ship');
  const centre = page.getByTestId('session-centre');
  await expect
    .poll(async () => {
      const s = (await ship.boundingBox())!;
      const m = (await centre.boundingBox())!;
      return Math.round(s.height) === 56 && Math.abs(s.x - m.x) <= 1 && s.y >= m.y + m.height - 1;
    })
    .toBe(true);
  await expect(ship.getByTestId('ship-decision')).toBeVisible();
});
