import { expect, test } from '@playwright/test';

import { boot, callsOf, dispatch, withTracker } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(({ page }) => withTracker(page));

test('detail w: the run opens a background tab, the toast opens its session', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'tickets.open', { project_id: 'shop' });
  await page.getByRole('tab', { name: 'List' }).click();
  const row = page.locator('[data-key="jira-acme:SHOP-151"]');
  await row.locator('.k-row-key').click();
  await page.keyboard.press('g');
  const detail = page.getByTestId('ticket-detail');
  await expect(detail.getByRole('heading', { level: 1 })).toHaveText('Checkout: show tax breakdown');
  await page.evaluate(() => window.__kelta!.stores.layout.flush());
  await detail.focus();
  await page.keyboard.press('w');
  const picker = page.getByTestId('workflow-picker');
  await expect(picker).toContainText('Implement, review and merge one ticket');
  await expect(picker).toContainText('triage');
  await page.keyboard.press('Enter');

  const toast = page.getByTestId('toasts');
  await expect(toast).toContainText('kelta-ticket-pass started on SHOP-151');
  const [run] = await callsOf(page, 'workflow_run');
  expect(run?.args).toMatchObject({ ticket: { key: 'SHOP-151' }, workflow: 'kelta-ticket-pass' });
  await expect(detail).toBeFocused();
  await expect(row).toHaveAttribute('title', /kelta-ticket-pass · Starting/);
  await expect(detail.locator('[data-run]')).toContainText('kelta-ticket-pass · Starting');

  const sid = await page.evaluate(() => {
    const args = window.__kelta!.stores.toasts.list.at(-1)!.toast.action!.args as { session_id: string };
    return args.session_id;
  });
  await dispatch(page, 'session.reveal', { session_id: sid });
  await expect(
    page.locator(`[data-testid="pane"][data-focused="true"] [data-session-id="${sid}"]`),
  ).toHaveCount(1);

  await expect(page.locator(`[data-testid="sidebar-session"][data-id="${sid}"]`)).toHaveCount(0);
  await expect(page.getByTestId('view-header')).toContainText('SHOP-151 Checkout: show tax breakdown');
  await dispatch(page, 'info.toggle');
  const sheet = page.getByTestId('info-drawer').getByTestId('workflow-runs');
  await expect(page.getByTestId('pane')).toHaveCount(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const agents = sheet.getByTestId('workflow-agent');
  await expect(agents).toHaveText(['●pick']);
  await agents.first().click();
  await expect(sheet.getByTestId('workflow-tail')).toContainText('Bash: Run the tests');
  await page.evaluate((session) => {
    const run = {
      run_id: `wf_${session.slice(0, 8)}-000`,
      session_id: session,
      name: 'kelta-ticket-pass',
      status: 'completed',
      phases: [
        { title: 'Pick', agents: [{ id: 'p', label: 'pick', done: true }] },
        { title: 'Implement', agents: [{ id: 'i', label: 'implement-#151', done: true }] },
      ],
      duration_ms: 90_000,
      total_tokens: 5000,
      total_tool_calls: 12,
      result: '{"status": "merged"}',
      logs: ['Picked #151'],
    };
    window.__keltaMock!.emit({ type: 'workflow.updated', run });
  }, sid);
  await expect(agents).toHaveText(['✓pick', '✓implement-#151']);
  await expect(sheet.getByTestId('workflow-run')).toContainText('1m 30s · 5,000 tokens · 12 tool calls');
});

test("the claimed item adopts the run: opening it moves the run into the item's tab (#491)", async ({
  page,
}) => {
  await boot(page);
  await dispatch(page, 'tickets.open', { project_id: 'shop' });
  await page.getByRole('tab', { name: 'List' }).click();
  await page.locator('[data-key="jira-acme:SHOP-151"] .k-row-key').click();
  await page.keyboard.press('g');
  await page.evaluate(() => window.__kelta!.stores.layout.flush());
  await page.getByTestId('ticket-detail').focus();
  await page.keyboard.press('w');
  await expect(page.getByTestId('workflow-picker')).toContainText('Implement, review and merge one ticket');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toasts')).toContainText('kelta-ticket-pass started on SHOP-151');

  const { id, sid } = await page.evaluate(() => {
    const w = window.__kelta!.stores.work.all.find((x) => x.run?.name === 'kelta-ticket-pass')!;
    return { id: w.id, sid: w.run!.session_id! };
  });
  await dispatch(page, 'work.go_claude', { id });
  await expect
    .poll(() =>
      page.evaluate(
        (s) =>
          window
            .__kelta!.stores.layout.get('shop')!
            .tabs.filter((t) => JSON.stringify(t.root).includes(s))
            .map((t) => t.work_item_id),
        sid,
      ),
    )
    .toEqual([id]);
  await expect(page.locator(`[data-testid="sidebar-session"][data-id="${sid}"]`)).toHaveCount(0);
  await expect(
    page.locator(`[data-testid="pane"][data-focused="true"] [data-session-id="${sid}"]`),
  ).toHaveCount(1);
  expect((await callsOf(page, 'work_resume')).map((c) => c.args)).toEqual([{ id }]);
});
