// The Workflows view (#564, #577): one Claude Code workflow's runs, a line each across its phases, outside any project.
import { expect, test, type Locator, type Page } from '@playwright/test';

import type { Layout } from '$lib/gen';

import { activeProject, boot, callsOf, dispatch, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const rows = (host: Locator, group: string) =>
  host.getByRole('region', { name: group }).locator('[data-run]');

async function globalSave(page: Page): Promise<unknown> {
  const saves = await callsOf(page, 'layout_save');
  return saves.filter((c) => (c.args as { layout: Layout }).layout.project_id === 'global').at(-1)?.args;
}

test('the rail and the palette action open the board, and the pick survives a reload', async ({ page }) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  await page.getByTestId('sidebar-workflows').click();
  await expect(host).toHaveAttribute('data-view', 'workflows');
  await expect(host.locator('[data-station]')).toHaveCount(7);
  await expect(rows(host, 'In progress')).toHaveCount(2);
  await expect(rows(host, 'Finished')).toHaveCount(1);
  await expect(page.getByTestId('view-header-title')).toHaveText('ticket-pass');
  await expect(page.getByTestId('view-header-description')).toContainText('One claimed ticket');
  await expect(page.getByTestId('view-header-title').locator('svg.k-icon')).toHaveCount(1);
  expect(await activeProject(page)).toBe('shop');

  await host.getByLabel('Workflow').selectOption('feature-build');
  await expect
    .poll(async () => JSON.stringify(await globalSave(page)))
    .toContain('"kind":"workflow_board","workflow":"feature-build"');
  await page.reload();
  await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'workflows');
  await expect(page.getByTestId('global-host').getByLabel('Workflow')).toHaveValue('feature-build');

  await page.getByTestId('sidebar-tickets').click();
  await dispatch(page, 'workflows.open');
  await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'workflows');
});

test('worst-case data: titles clamp to one line, labels ellipsize, 30 runs scroll with the left cell sticky', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  const host = page.getByTestId('global-host');
  await expect(host.locator('[data-station]')).toHaveCount(7);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const { phases } = mock.state.workflowBoard;
    const base = structuredClone(mock.state.workflowBoard.runs[0]!);
    const runs = Array.from({ length: 30 }, (_, i) => ({
      ...base,
      run_id: `wf_${i}`,
      phase: phases[i % 7]!.title,
      ticket_number: 1000 + i,
      title: `Run ${i}`,
      status: null,
      last_activity_ms: Date.now(),
      ticket: null,
    }));
    runs[0]!.title = 'x'.repeat(200);
    runs[1]!.title = '日本語のタイトル'.repeat(12);
    runs[2]!.project = 'mossyleaf-studio-accounts-and-billing-service-v2';
    mock.state.workflowBoard.runs = runs;
    mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_0' } as never });
  });
  await expect(rows(host, 'In progress')).toHaveCount(30);
  for (const i of [0, 1]) {
    const row = host.locator(`[data-run="wf_${i}"]`);
    expect(await row.locator('.title').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    expect((await row.boundingBox())!.height).toBeLessThanOrEqual(37);
  }
  const badge = host.locator('.proj .k-badge', { hasText: 'mossyleaf-studio' });
  const fit = await badge.evaluate((el) => ({
    clipped: el.scrollWidth > el.clientWidth,
    inside: el.getBoundingClientRect().width <= el.closest('.proj')!.getBoundingClientRect().width + 1,
  }));
  expect(fit).toEqual({ clipped: true, inside: true });

  const scroll = host.locator('.scroll');
  expect(
    await scroll.evaluate((el) => [el.scrollHeight > el.clientHeight, el.scrollWidth > el.clientWidth]),
  ).toEqual([true, true]);
  await scroll.evaluate((el) => {
    el.scrollLeft = 200;
    el.scrollTop = 300;
  });
  // A refresh must not pull the view back to the selected row.
  const top = await scroll.evaluate((el) => el.scrollTop);
  const reads = (await callsOf(page, 'workflow_board')).length;
  await page.evaluate(() =>
    window.__keltaMock!.emit({ type: 'workflow.updated', run: { run_id: 'wf_0' } as never }),
  );
  await expect.poll(async () => (await callsOf(page, 'workflow_board')).length).toBeGreaterThan(reads);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  expect(await scroll.evaluate((el) => el.scrollTop)).toBe(top);
  const edge = (await scroll.boundingBox())!;
  const left = (await host.locator('[data-run="wf_0"] .left').boundingBox())!;
  expect(Math.abs(left.x - edge.x)).toBeLessThanOrEqual(1);
  const stations = (await host.locator('.stations').boundingBox())!;
  expect(Math.abs(stations.y - edge.y)).toBeLessThanOrEqual(1);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

    test(`workflows screenshot ${colorScheme}`, async ({ page }) => {
      await boot(page);
      await page.getByTestId('sidebar-workflows').click();
      const host = page.getByTestId('global-host');
      await expect(host.locator('[data-station]')).toHaveCount(7);
      await page.evaluate(() => {
        const mock = window.__keltaMock!;
        const failed = {
          ...structuredClone(mock.state.workflowBoard.runs[0]!),
          run_id: 'wf_failed',
          phase: 'Code',
          status: 'failed',
          ended_at_ms: Date.now() - 60_000,
          ticket_number: 141,
          title: 'Retry the payment webhook',
        };
        mock.state.workflowBoard.runs.push(failed);
        mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_failed' } as never });
      });
      await expect(host.locator('[data-run="wf_failed"][data-state="failed"]')).toBeVisible();
      const path = test.info().outputPath(`workflows-${colorScheme}.png`);
      await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
      await test.info().attach(`workflows-${colorScheme}`, { path, contentType: 'image/png' });
    });
  });
}
