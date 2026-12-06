// The Workflows view (#564): one Claude Code workflow's runs by phase, outside any project.
import { expect, test, type Page } from '@playwright/test';

import type { Layout } from '$lib/gen';

import { activeProject, boot, callsOf, dispatch, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

async function globalSave(page: Page): Promise<unknown> {
  const saves = await callsOf(page, 'layout_save');
  return saves.filter((c) => (c.args as { layout: Layout }).layout.project_id === 'global').at(-1)?.args;
}

test('the rail and the palette action open the board, and the pick survives a reload', async ({ page }) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  await page.getByTestId('sidebar-workflows').click();
  await expect(host).toHaveAttribute('data-view', 'workflows');
  await expect(host.getByRole('group')).toHaveCount(7);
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

test('worst-case data: long titles clamp, labels ellipsize, a crowded column scrolls', async ({ page }) => {
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  const host = page.getByTestId('global-host');
  await expect(host.getByRole('group')).toHaveCount(7);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const base = structuredClone(mock.state.workflowBoard.runs[0]!);
    const runs = Array.from({ length: 60 }, (_, i) => ({
      ...base,
      run_id: `wf_${i}`,
      phase: 'Spec',
      ticket_number: 1000 + i,
      title: `Run ${i}`,
      agent: 'spec-shop',
      ticket: null,
    }));
    runs[0]!.title = 'x'.repeat(200);
    runs[1]!.agent = 'agent-'.repeat(10);
    runs[2]!.title = '日本語のタイトル'.repeat(12);
    runs[3]!.project = 'mossyleaf-studio-accounts-and-billing-service-v2';
    mock.state.workflowBoard.runs = runs;
    mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_0' } as never });
  });
  const spec = host.getByRole('group', { name: 'Spec column' });
  await expect(spec.locator('.card')).toHaveCount(60);
  const cards = spec.locator('.cards');
  expect(await cards.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  for (const i of [0, 2]) {
    const title = spec.locator('.card-title').nth(i);
    const { h, line } = await title.evaluate((el) => ({
      h: el.getBoundingClientRect().height,
      line: parseFloat(getComputedStyle(el).lineHeight) || 24,
    }));
    expect(h).toBeLessThanOrEqual(line * 2 + 1);
  }
  expect(
    await spec
      .locator('.agent')
      .nth(1)
      .evaluate((el) => el.scrollWidth > el.clientWidth),
  ).toBe(true);
  const badge = spec.locator('.proj .k-badge', { hasText: 'mossyleaf-studio' });
  const fit = await badge.evaluate((el) => ({
    clipped: el.scrollWidth > el.clientWidth,
    inside: el.getBoundingClientRect().width <= el.closest('.proj')!.getBoundingClientRect().width + 1,
  }));
  expect(fit).toEqual({ clipped: true, inside: true });
  const over = await spec.evaluate((lane) => {
    const w = lane.getBoundingClientRect().width;
    return [...lane.querySelectorAll('.card')].some((c) => c.getBoundingClientRect().width > w);
  });
  expect(over).toBe(false);
});
