import { expect, test, type Page } from '@playwright/test';

import type { Layout } from '$lib/gen';

import { activeProject, boot, callsOf, cssColor, dispatch, withTracker } from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(({ page }) => withTracker(page));

async function globalSave(page: Page): Promise<unknown> {
  const saves = await callsOf(page, 'layout_save');
  return saves.filter((c) => (c.args as { layout: Layout }).layout.project_id === 'global').at(-1)?.args;
}

test('Tickets and Reviews show from the rail, leave for the item project and come back after a restart', async ({
  page,
}) => {
  await boot(page);
  const host = page.getByTestId('global-host');

  await dispatch(page, 'tickets.open');
  await expect(host).toHaveAttribute('data-view', 'tickets');
  await expect(page.locator('[data-testid="sidebar-session"][aria-current="page"]')).toHaveCount(0);
  const pane = host.getByTestId('tickets-pane');
  await expect(pane.locator('[data-key]').first()).toBeVisible();
  expect(await activeProject(page)).toBe('shop');
  await expect.poll(() => globalSave(page)).toMatchObject({ layout: { active_tab: 'tickets' } });

  await pane.focus();
  await page.keyboard.press('Shift+Enter');
  await expect(host).toHaveAttribute('data-view', 'overview');
  await expect(page.getByTestId('workspace').getByTestId('ticket-detail')).toBeVisible();
  await expect.poll(() => globalSave(page)).toMatchObject({ layout: { active_tab: 'overview' } });

  await page.keyboard.press('Control+Alt+Shift+R');
  await expect(host).toHaveAttribute('data-view', 'reviews');
  await expect(host.getByTestId('reviews-pane')).toBeVisible();
  await expect.poll(() => globalSave(page)).toMatchObject({ layout: { active_tab: 'reviews' } });
  await page.reload();
  await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'reviews');
});

test('p on a ticket lands on its PR in Reviews, and its linked ticket leads back, without opening a project', async ({
  page,
}) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  await dispatch(page, 'tickets.open');
  await host.locator('[data-key="redmine-corp:4567"] .k-row-key').click();
  await page.keyboard.press('p');

  await expect(host).toHaveAttribute('data-view', 'reviews');
  await expect(host.locator('[data-testid="reviews-pane"] .row.selected')).toHaveAttribute(
    'data-key',
    'gitlab-corp:fin/billing/core#42',
  );
  const detail = host.getByTestId('review-detail');
  await expect(detail).toHaveAttribute('aria-label', 'Review fin/billing/core#42');

  await detail.getByRole('button', { name: 'Open 4567' }).click();
  await expect(host).toHaveAttribute('data-view', 'tickets');
  await expect(host.locator('[data-key="redmine-corp:4567"]')).toHaveClass(/selected/);
  expect(await activeProject(page)).toBe('shop');
});

test('Now, Reviews and Tickets fill the window: the pane reaches the bottom, even above an empty state', async ({
  page,
}) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  for (const height of [900, 600]) {
    await page.setViewportSize({ width: 1440, height });
    for (const view of ['inbox', 'reviews', 'tickets']) {
      await dispatch(page, `${view}.open`);
      const pane = host.getByTestId(`${view}-pane`);
      await expect(pane).toBeVisible();
      for (const filter of ['', 'no-such-item-zzz']) {
        if (filter) {
          await page.keyboard.press('/');
          await page.keyboard.type(filter);
        }
        const bottom = async (l: typeof host): Promise<number> => {
          const b = (await l.boundingBox())!;
          return b.y + b.height;
        };
        const want = await bottom(host);
        const msg = `${view} at ${height}px, filter "${filter}"`;
        await expect.poll(async () => Math.abs((await bottom(pane)) - want), msg).toBeLessThanOrEqual(1);
      }
    }
  }
});

test('Reviews keeps the brief beside the list down to a 900px window, under it below (#401)', async ({
  page,
}) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  await dispatch(page, 'reviews.open');
  const pane = host.getByTestId('reviews-pane');
  await expect(host.getByTestId('review-brief')).toBeVisible();
  for (const [width, beside] of [
    [1440, true],
    [872, true],
    [796, false],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await expect(pane.locator('.row[data-key]').first()).toBeVisible();
    await expect
      .poll(async () => {
        const list = (await pane.locator('.list').boundingBox())!;
        const side = (await pane.locator('.side').boundingBox())!;
        return beside ? side.x >= list.x + list.width - 1 : side.y >= list.y + list.height - 1;
      }, `${width}px`)
      .toBe(true);
    const over = await pane
      .locator('.row[data-key]')
      .evaluateAll((rows) => rows.filter((r) => r.scrollWidth > r.clientWidth + 1).length);
    expect(over, `${width}px`).toBe(0);
  }
});

test('selected rows wear the 3px ink bar and keys are neutral in the Queue, Tickets and Pull requests', async ({
  page,
}) => {
  await boot(page);
  const ink = await cssColor(page, 'var(--ink-1)');
  const muted = await cssColor(page, 'var(--ink-2)');
  const style = (sel: string) =>
    page
      .locator(sel)
      .first()
      .evaluate((e) => {
        const c = getComputedStyle(e);
        return { shadow: c.boxShadow, color: c.color };
      });
  const bar = `${ink} 3px 0px 0px 0px inset`;

  await dispatch(page, 'inbox.open');
  await expect(page.getByTestId('inbox-pane').locator('.row.selected').first()).toBeVisible();
  expect((await style('[data-testid="inbox-pane"] .row.selected')).shadow).toContain(bar);
  expect((await style('[data-testid="inbox-pane"] .row.grid:not(.selected) .id')).color).toBe(muted);

  await dispatch(page, 'tickets.open');
  const tickets = page.getByTestId('tickets-pane');
  await expect(tickets.locator('.k-row-key').first()).toBeVisible();
  if (!(await tickets.locator('.k-signal-row.selected').count())) await page.keyboard.press('ArrowDown');
  await expect(tickets.locator('.k-signal-row.selected').first()).toBeVisible();
  expect((await style('[data-testid="tickets-pane"] .k-signal-row.selected')).shadow).toContain(bar);
  expect((await style('[data-testid="tickets-pane"] .k-signal-row:not(.selected) .k-row-key')).color).toBe(
    muted,
  );

  await dispatch(page, 'reviews.open');
  await expect(page.getByTestId('reviews-pane').locator('.row.selected').first()).toBeVisible();
  expect((await style('[data-testid="reviews-pane"] .row.selected')).shadow).toContain(bar);
  expect((await style('[data-testid="reviews-pane"] .row.grid:not(.selected) .num')).color).toBe(muted);
});

test('the view keys switch between Queue, Tickets and Pull requests from inside them; refresh keeps its own key (#763)', async ({
  page,
}) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  await dispatch(page, 'tickets.open');
  const tickets = host.getByTestId('tickets-pane');
  await expect(tickets.locator('[data-key]').first()).toBeVisible();
  await tickets.press('Control+Alt+Shift+R');
  await expect(host).toHaveAttribute('data-view', 'reviews');
  const prs = host.getByTestId('reviews-pane');
  await expect(prs.locator('.row[data-key]').first()).toBeVisible();
  await prs.press('Control+Alt+Shift+B');
  await expect(host).toHaveAttribute('data-view', 'tickets');
  const refreshes = async () =>
    (await callsOf(page, 'tracker_list')).filter((c) => JSON.stringify(c.args).includes('"refresh":true'))
      .length;
  const before = await refreshes();
  await tickets.press('Control+Shift+R');
  await expect.poll(refreshes).toBeGreaterThan(before);
  await expect(host).toHaveAttribute('data-view', 'tickets');
  await tickets.press('Control+Alt+Shift+Digit0');
  await expect(host).toHaveAttribute('data-view', 'now');
});
