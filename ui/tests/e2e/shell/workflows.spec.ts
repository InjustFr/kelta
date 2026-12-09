// The Workflows view (#564, #577, #627): one Claude Code workflow's runs as a board, a column per phase and a card per run, outside any project.
import { expect, test, type Locator, type Page } from '@playwright/test';

import type { Layout } from '$lib/gen';

import { SESSIONS, activeProject, boot, callsOf, dispatch, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const CLAUDE_RUN = {
  run_id: 'wf_a1b2c3d4',
  session_id: SESSIONS.shopClaude,
  name: 'ticket-pass',
  status: 'running',
  phases: [
    { title: 'Triage', agents: [{ id: 'a1', label: 'triage-shop#142', done: true }] },
    { title: 'Spec', agents: [{ id: 'a2', label: 'spec-shop#142', done: false }] },
  ],
  duration_ms: null,
  total_tokens: null,
  total_tool_calls: null,
  result: null,
  logs: ['Triage: ready', 'Spec: reading the code'],
};
const emitClaudeRun = (page: Page) =>
  page.evaluate(
    (run) => window.__keltaMock!.emit({ type: 'workflow.updated', run: run as never }),
    CLAUDE_RUN,
  );

/** Under motion a leaving card stays in the DOM for a moment: scope card locators by column. */
const cards = (host: Locator, column: string) => host.locator(`[data-column="${column}"] [data-run]`);

/** Moves wf_a1b2c3d4 from Spec to Code through the mock; the most animations (its own, or the flying copy) its card in Code ran over 10 frames (-1: never arrived). */
const moveRun = (page: Page) =>
  page.evaluate(async () => {
    const mock = window.__keltaMock!;
    mock.state.workflowBoard.runs[0]!.phase = 'Code';
    mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_a1b2c3d4' } as never });
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    let el: Element | null = null;
    for (let i = 0; i < 120 && !el; i++) {
      await frame();
      el = document.querySelector('[data-column="Code"] [data-run="wf_a1b2c3d4"]');
    }
    let most = 0;
    for (let i = 0; i < 10 && el; i++) {
      most = Math.max(most, el.getAnimations().length + document.querySelectorAll('[data-travel]').length);
      await frame();
    }
    return el ? most : -1;
  });

/** Moves wf_a1b2c3d4 from Spec to `phase` and freezes the flying copy `ms` into its flight (#638): its centre, the two lanes' edges, its opacity, and how many lanes scroll sideways. */
const flyRun = (page: Page, phase: string, ms: number) =>
  page.evaluate(
    async ([phase, ms]) => {
      const seen = new Promise<HTMLElement>((resolve) => {
        const mo = new MutationObserver(() => {
          const g = document.querySelector<HTMLElement>('[data-travel]');
          if (g) {
            mo.disconnect();
            resolve(g);
          }
        });
        mo.observe(document.body, { childList: true });
      });
      const mock = window.__keltaMock!;
      mock.state.workflowBoard.runs[0]!.phase = phase!;
      mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_a1b2c3d4' } as never });
      const ghost = await seen;
      const a = ghost.getAnimations()[0]!;
      a.pause();
      a.currentTime = Number(ms);
      const lane = (c: string) =>
        document.querySelector(`[data-column="${c}"] .lane`)!.getBoundingClientRect();
      const g = ghost.getBoundingClientRect();
      return {
        mid: (g.left + g.right) / 2,
        fromRight: lane('Spec').right,
        toLeft: lane(phase!).left,
        opacity: getComputedStyle(ghost).opacity,
        wide: [...document.querySelectorAll('.lane')].filter((l) => l.scrollWidth > l.clientWidth).length,
      };
    },
    [phase, ms] as const,
  );

/** Lands the frozen copy. */
const land = (page: Page) =>
  page.evaluate(() =>
    document.querySelectorAll('[data-travel]').forEach((g) => g.getAnimations().forEach((a) => a.finish())),
  );

async function globalSave(page: Page): Promise<unknown> {
  const saves = await callsOf(page, 'layout_save');
  return saves.filter((c) => (c.args as { layout: Layout }).layout.project_id === 'global').at(-1)?.args;
}

test('the rail and the palette action open the board, and the pick survives a reload', async ({ page }) => {
  await boot(page);
  const host = page.getByTestId('global-host');
  await page.getByTestId('sidebar-workflows').click();
  await expect(host).toHaveAttribute('data-view', 'workflows');
  await expect(host.locator('[data-column]')).toHaveCount(8);
  await expect(cards(host, 'Spec')).toHaveCount(1);
  await expect(cards(host, 'PR')).toHaveCount(1);
  await expect(cards(host, 'Finished')).toHaveCount(1);
  await expect(page.getByTestId('view-header-title')).toHaveText('ticket-pass');
  await expect(page.getByTestId('view-header-description')).toContainText('One claimed ticket');
  await expect(page.getByTestId('view-header-title').locator('svg.k-icon')).toHaveCount(1);
  expect(await activeProject(page)).toBe('shop');

  await host.locator('[data-workflow="feature-build"]').click();
  await expect
    .poll(async () => JSON.stringify(await globalSave(page)))
    .toContain('"kind":"workflow_board","workflow":"feature-build"');
  await page.reload();
  await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'workflows');
  await expect(page.getByTestId('global-host').locator('[data-workflow="feature-build"]')).toHaveAttribute(
    'aria-current',
    'true',
  );
  await expect(page.getByTestId('view-header-title')).toHaveText('feature-build');

  await page.getByTestId('sidebar-tickets').click();
  await dispatch(page, 'workflows.open');
  await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'workflows');
});

test('the list shows every workflow with its counts, and ] moves the board to the next one', async ({
  page,
}) => {
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  const host = page.getByTestId('global-host');
  const items = host.locator('[data-workflow]');
  await expect(items).toHaveCount(2);
  await expect(items.first()).toHaveAttribute('data-workflow', 'ticket-pass');
  await expect(host.locator('[data-workflow="ticket-pass"] .counts')).toHaveText('2 running · 1 failed');
  await expect(host.locator('[data-workflow="feature-build"] .counts')).toHaveText('1 running');
  await expect(items.first().locator('svg.k-icon')).toHaveCount(1);
  await expect(host.getByTestId('workflow-board')).toBeFocused();

  await page.keyboard.press(']');
  await expect(page.getByTestId('view-header-title')).toHaveText('feature-build');
  await expect
    .poll(async () => (await callsOf(page, 'workflow_board')).at(-1)?.args)
    .toEqual({ workflow: 'feature-build' });
  await expect(host.locator('[data-workflow="feature-build"]')).toHaveAttribute('aria-current', 'true');
});

test('a failed run shows its failing phase and reason in the detail (#651)', async ({ page }) => {
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  const host = page.getByTestId('global-host');
  await expect(host.locator('[data-column]')).toHaveCount(8);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    mock.state.workflowBoard.runs.push({
      ...structuredClone(mock.state.workflowBoard.runs[0]!),
      run_id: 'wf_failed',
      phase: 'Code',
      status: 'failed',
      result_status: 'failed',
      error: 'cargo nextest: 2 tests failed',
      ended_at_ms: Date.now() - 60_000,
      ticket_number: 141,
      title: 'Retry the payment webhook',
    });
    mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_failed' } as never });
  });
  await expect(
    host.locator('[data-column="Code"] [data-run="wf_failed"][data-state="failed"]'),
  ).toBeVisible();
  await host.locator('[data-run="wf_failed"]').click();
  const detail = host.getByTestId('run-detail');
  await expect(detail.getByTestId('run-reason')).toHaveText('Code: cargo nextest: 2 tests failed');
  await expect(detail.locator('header')).toContainText('Failed');
  await expect(detail.locator('header')).not.toContainText('Failed failed');
});

test('clicking a run opens its detail with its phases and agents; Ticket opens the browser with the tracker setting off', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.__keltaMockSettings = { 'app.tracker_views': false };
  });
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  const host = page.getByTestId('global-host');
  await expect(host.locator('[data-column]')).toHaveCount(8);
  await emitClaudeRun(page);
  await host.locator('[data-run="wf_a1b2c3d4"]').click();
  const d = host.getByTestId('run-detail');
  await expect(d).toBeVisible();
  await expect(d.locator('[data-phase]')).toHaveCount(2);
  await expect(d.getByRole('img', { name: 'done' })).toHaveCount(1);
  await expect(d.getByRole('img', { name: 'running' })).toHaveCount(1);
  await expect(d.getByRole('button', { name: 'Open session' })).toBeVisible();
  const ticket = d.getByRole('button', { name: 'Ticket' });
  await expect(ticket.locator('svg.k-icon')).toHaveCount(2);
  await ticket.click();
  await expect.poll(async () => (await callsOf(page, 'open_external')).length).toBe(1);
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(0);
});

test('worst-case data: titles clamp to two lines without overflow, labels ellipsize, 30 cards scroll in their lane, 12 phases scroll sideways', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 600 });
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  const host = page.getByTestId('global-host');
  await expect(host.locator('[data-column]')).toHaveCount(8);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const base = structuredClone(mock.state.workflowBoard.runs[0]!);
    const runs = Array.from({ length: 30 }, (_, i) => ({
      ...base,
      run_id: `wf_${i}`,
      phase: 'Code',
      ticket_number: 1000 + i,
      title: `Run ${i}`,
      status: null,
      started_at_ms: Date.now() - i * 60_000,
      last_activity_ms: Date.now(),
      ticket: null,
    }));
    runs[0]!.title = 'x'.repeat(200);
    runs[1]!.title =
      'Rate-limit the login endpoint and lock the account after five failed attempts, then email the owner a reset link now';
    runs[2]!.title = '日本語のタイトル'.repeat(12);
    runs[3]!.title = '🚀✨🔥'.repeat(30);
    runs[4]!.agent = 'a-very-long-agent-label-for-the-code-pass';
    runs[5]!.project = 'mossyleaf-studio-accounts-and-billing-service-v2';
    // A Failed card shows a state word beside the icon (like Needs you): its key must still fit (#638).
    Object.assign(runs[6]!, {
      ticket_number: null,
      ticket_key: 'KELTA-638',
      status: 'failed',
      ended_at_ms: Date.now() - 60_000,
    });
    Object.assign(runs[7]!, {
      ticket_number: null,
      ticket_key: 'PLATFORM-1234567890-VERYLONG',
      status: 'failed',
      ended_at_ms: Date.now() - 60_000,
    });
    mock.state.workflowBoard.runs = runs;
    mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_0' } as never });
  });
  const code = host.locator('[data-column="Code"]');
  await expect(cards(host, 'Code')).toHaveCount(30);
  await expect(code.locator('.count')).toHaveText('30');
  for (const i of [0, 1, 2, 3]) {
    const card = code.locator(`[data-run="wf_${i}"]`);
    const fit = await card.locator('.title').evaluate((el) => ({
      lines: el.clientHeight <= 37,
      wide: el.scrollWidth <= el.clientWidth + 1,
    }));
    expect(fit).toEqual({ lines: true, wide: true });
    const lane = (await code.locator('.lane').boundingBox())!;
    const box = (await card.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(lane.x + lane.width + 1);
  }
  expect(
    await code.locator('[data-run="wf_1"] .title').evaluate((el) => el.scrollHeight > el.clientHeight),
  ).toBe(true);
  for (const [i, sel] of [
    [4, '.detail'],
    [5, '.proj-name'],
  ] as const) {
    const card = code.locator(`[data-run="wf_${i}"]`);
    const fit = await card.locator(sel).evaluate((el) => ({
      clipped: el.scrollWidth > el.clientWidth,
      inside: el.getBoundingClientRect().right <= el.closest('.card')!.getBoundingClientRect().right + 1,
    }));
    expect(fit).toEqual({ clipped: true, inside: true });
  }

  const key = code.locator('[data-run="wf_6"][data-state="failed"] .key');
  // +1: Chromium rounds scrollWidth and clientWidth apart on fractional text widths. The column's 248px min leaves room for wider Linux fonts.
  expect(await key.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect((await code.locator('.lane').boundingBox())!.width).toBeLessThan(250);
  // A long key ellipsizes in its track: it stops before the time and the lane never scrolls sideways.
  const long = await code.locator('[data-run="wf_7"]').evaluate((card) => ({
    clipped: card.querySelector('.key')!.scrollWidth > card.querySelector('.key')!.clientWidth,
    before:
      card.querySelector('.key')!.getBoundingClientRect().right <=
      card.querySelector('.when')!.getBoundingClientRect().left + 1,
    wide: card.closest('.lane')!.scrollWidth > card.closest('.lane')!.clientWidth,
  }));
  expect(long).toEqual({ clipped: true, before: true, wide: false });

  const lane = code.locator('.lane');
  const head = code.locator('h3');
  expect(await lane.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const y0 = (await head.boundingBox())!.y;
  await lane.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  expect((await head.boundingBox())!.y).toBe(y0);
  await expect(head).toBeInViewport();

  await page.evaluate(() => {
    const m = window.__keltaMock!;
    const base = structuredClone(m.state.workflowBoard.runs[0]!);
    m.state.workflowBoard.phases = Array.from({ length: 12 }, (_, i) => ({
      title: `Phase ${i + 1}`,
      detail: '',
      declared: true,
    }));
    const run = (id: string, phase: string) => ({
      ...base,
      run_id: id,
      phase,
      status: null,
      last_activity_ms: Date.now(),
    });
    m.state.workflowBoard.runs = [run('wf_p1', 'Phase 1'), run('wf_p12', 'Phase 12')];
    m.emit({ type: 'workflow.updated', run: { run_id: 'wf_p1' } as never });
  });
  await expect(host.locator('[data-column]')).toHaveCount(13);
  expect(await host.locator('.board').evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  const far = host.locator('[data-run="wf_p12"]');
  await expect(far).not.toBeInViewport();
  await host.getByTestId('workflow-board').focus();
  await page.keyboard.press('ArrowRight');
  await expect(far).toHaveAttribute('aria-current', 'true');
  await expect(far).toBeInViewport();
});

test.describe('with motion on', () => {
  test.use({ reducedMotion: 'no-preference' });

  test('a run that reaches the next phase moves its card there', async ({ page }) => {
    await boot(page);
    await page.getByTestId('sidebar-workflows').click();
    const host = page.getByTestId('global-host');
    await expect(cards(host, 'Spec')).toHaveCount(1);
    expect(await moveRun(page)).toBeGreaterThan(0);
    await expect(cards(host, 'Spec')).toHaveCount(0);
  });

  test('a run that skips a phase flies over the board, outside the lanes (#638)', async ({ page }) => {
    await boot(page);
    await page.getByTestId('sidebar-workflows').click();
    const host = page.getByTestId('global-host');
    await expect(cards(host, 'Spec')).toHaveCount(1);
    const f = await flyRun(page, 'Review', 20);
    expect(f.mid).toBeGreaterThan(f.fromRight);
    expect(f.mid).toBeLessThan(f.toLeft);
    expect(f.opacity).toBe('1');
    expect(f.wide).toBe(0);
    await land(page);
    await expect(page.locator('[data-travel]')).toHaveCount(0);
    await expect(cards(host, 'Review')).toHaveCount(1);
    await expect(cards(host, 'Review')).toHaveCSS('opacity', '1');
    await expect(cards(host, 'Spec')).toHaveCount(0);
  });
});

test('under reduced motion the card is simply in its new column', async ({ page }) => {
  await boot(page);
  await page.getByTestId('sidebar-workflows').click();
  await expect(cards(page.getByTestId('global-host'), 'Spec')).toHaveCount(1);
  expect(await moveRun(page)).toBe(0);
});

/** The mock home with no workflow at all, or with workflows but no run in 24 h. */
async function emptyBoard(page: Page, none: boolean): Promise<void> {
  await boot(page);
  await page.evaluate((n) => {
    const m = window.__keltaMock!;
    m.state.workflowBoard = n
      ? { ...m.state.workflowBoard, workflows: [], workflow: null, phases: [], runs: [] }
      : { ...m.state.workflowBoard, runs: [] };
    m.state.workflowRuns = [];
  }, none);
  await page.getByTestId('sidebar-workflows').click();
}

test('with no workflow in the home, Workflows shows the none-found state', async ({ page }) => {
  await emptyBoard(page, true);
  const host = page.getByTestId('global-host');
  await expect(host.getByText('No workflows yet.')).toBeVisible();
  await expect(
    host.getByText(
      "Kelta lists the .js workflows in ~/.claude/workflows and in each project's .claude/workflows.",
    ),
  ).toBeVisible();
  await expect(host.locator('use[href="#i-workflow"]')).toHaveCount(1);
});

test('no run in 24 h: every column is drawn with an empty lane and one line above', async ({ page }) => {
  await emptyBoard(page, false);
  const host = page.getByTestId('global-host');
  await expect(host.locator('[data-column]')).toHaveCount(8);
  await expect(host.locator('[data-run]')).toHaveCount(0);
  await expect(host.locator('.count')).toHaveText(Array(8).fill('0'));
  await expect(host.getByTestId('board-norun')).toHaveText('No run in the last 24 hours.');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

    test.describe('with motion on', () => {
      test.use({ reducedMotion: 'no-preference' });

      test(`workflows move screenshot ${colorScheme}, a card flying from Spec to Review`, async ({
        page,
      }) => {
        await boot(page);
        await page.getByTestId('sidebar-workflows').click();
        const host = page.getByTestId('global-host');
        await expect(cards(host, 'Spec')).toHaveCount(1);
        await flyRun(page, 'Review', 40);
        const path = test.info().outputPath(`workflows-move-${colorScheme}.png`);
        // No `animations: 'disabled'`: it would finish the copy.
        await page.screenshot({ path, caret: 'hide' });
        await test.info().attach(`workflows-move-${colorScheme}`, { path, contentType: 'image/png' });
        await land(page);
      });
    });

    test(`workflows screenshot ${colorScheme}, detail open on a running run`, async ({ page }) => {
      await boot(page);
      await page.getByTestId('sidebar-workflows').click();
      const host = page.getByTestId('global-host');
      await expect(host.locator('[data-column]')).toHaveCount(8);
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
        const needs = {
          ...structuredClone(mock.state.workflowBoard.runs[0]!),
          run_id: 'wf_needs',
          phase: 'Review',
          session_uuid: '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a0005',
          ticket_number: 143,
          title: 'Add a coupon field',
        };
        mock.state.workflowBoard.runs.push(failed, needs);
        mock.emit({ type: 'workflow.updated', run: { run_id: 'wf_failed' } as never });
      });
      await expect(host.locator('[data-run="wf_failed"][data-state="failed"]')).toBeVisible();
      await expect(host.locator('[data-run="wf_needs"][data-state="needs"]')).toBeVisible();
      await emitClaudeRun(page);
      await host.locator('[data-run="wf_a1b2c3d4"]').click();
      await expect(host.getByTestId('run-detail').getByRole('img', { name: 'running' })).toBeVisible();
      const path = test.info().outputPath(`workflows-${colorScheme}.png`);
      await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
      await test.info().attach(`workflows-${colorScheme}`, { path, contentType: 'image/png' });
    });

    for (const [name, none] of [
      ['none', true],
      ['norun', false],
    ] as const)
      test(`workflows empty screenshot ${name} ${colorScheme}`, async ({ page }) => {
        await emptyBoard(page, none);
        await expect(
          page
            .getByTestId('global-host')
            .locator(none ? '.k-empty' : '[data-column]')
            .first(),
        ).toBeVisible();
        const path = test.info().outputPath(`workflows-${name}-${colorScheme}.png`);
        await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
        await test.info().attach(`workflows-${name}-${colorScheme}`, { path, contentType: 'image/png' });
      });
  });
}
