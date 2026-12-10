// The page of a workflow run (#901): subject, PR, checks, timeline, decisions and failure, from the run contract alone.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, dispatch, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const FACTS = 'wf_r3a7b8c9d';
const GENERIC = 'wf_d4e5f6a7';
const FAILED = 'wf_f6a7b8c9';

async function openRun(page: Page, id: string, alone = false): Promise<void> {
  await boot(page);
  if (alone) {
    await page.evaluate((run) => {
      window.__keltaMock!.state.workflowRuns.find((r) => r.run_id === run)!.session_uuid =
        '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a00ff';
    }, id);
  }
  await page.getByTestId('header-home').click();
  const row = page.getByTestId('home-listbox').locator(`[data-id="${id}"]`);
  if (id === GENERIC) await page.getByTestId('home-fold').first().click();
  await row.click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
}

test('the run that reports facts: subject, PR with its CI, checks, change stat, decisions, question and timeline', async ({
  page,
}) => {
  await openRun(page, FACTS);
  const rail = page.getByTestId('run-rail');
  await expect(rail.getByTestId('run-subject')).toContainText('SHOP-153');
  await expect(rail.getByTestId('run-subject').getByRole('link', { name: 'Open ticket' })).toBeVisible();
  await expect(rail.getByTestId('run-pr')).toContainText('#311 open');
  await expect(rail.getByTestId('run-pr-checks')).toContainText('ci / test');
  const checks = rail.getByTestId('run-checks').locator('li');
  await expect(checks).toHaveText([/Failed\s*UI tests/, /Passed\s*Rust tests/]);
  await expect(rail.getByTestId('run-checks').locator('details').first()).toHaveAttribute('open', '');
  await expect(rail.getByTestId('run-changed')).toContainText('+214 −37 in 6 files');

  const aside = page.getByTestId('run-aside');
  await expect(aside.getByTestId('run-decisions')).toContainText('Retry up to three times');
  await expect(aside.getByTestId('run-findings')).toContainText('High');
  await expect(aside.getByTestId('run-findings')).toContainText('1 open, 0 resolved');
  const steer = aside.getByTestId('run-steer-slot');
  await expect(steer.getByRole('heading', { name: 'Steer this run' })).toBeVisible();
  await expect(steer.getByRole('button')).toHaveText(['Fix with Claude', 'Redirect']);
  await steer.getByRole('button', { name: 'Redirect' }).click();
  await expect(steer.getByLabel('What should change')).toBeFocused();
  await expect(steer.getByLabel('Restart from').locator('option')).toHaveText([
    'Triage',
    'Spec',
    'Code',
    'Review',
    'PR',
    'Merge',
    'Deploy',
  ]);
  await expect(steer.getByRole('button', { name: /^Redirect from/ })).toBeDisabled();

  const question = page.getByTestId('run-question');
  await expect(question).toContainText('The run asks');
  await expect(question.locator('ol li')).toHaveText(['Ship', 'Fix first']);
  await expect(question.getByRole('button')).toHaveCount(0);

  const steps = page.getByTestId('run-step');
  await expect(steps).toHaveText([/^Review/, /^Code/, /^Triage/]);
  await expect(steps.nth(1).locator('code')).toHaveText([
    'git push -u origin feat/ticket-153',
    'pnpm exec vitest run',
    'cargo nextest run -p kelta-core',
  ]);

  await expect(page.getByTestId('session-workflow')).toContainText('ticket-pass, started');
  await expect(page.getByTestId('session-branch')).toHaveText('feat/SHOP-153');
  await page.getByTestId('session-title').getByRole('link', { name: 'SHOP-153' }).click();
  expect((await callsOf(page, 'open_external')).at(-1)?.args).toEqual({
    url: 'https://acme.atlassian.net/browse/SHOP-153',
  });
});

test('a run that reports nothing still reads: arguments, agents, commands, log', async ({ page }) => {
  await openRun(page, GENERIC, true);
  const rail = page.getByTestId('run-rail');
  await expect(rail.getByTestId('run-subject')).toContainText('No subject reported');
  await expect(rail.getByText('Run arguments')).toBeVisible();
  await expect(rail.getByTestId('run-pr')).toHaveCount(0);
  await expect(rail.getByTestId('run-checks')).toHaveCount(0);
  await expect(rail.getByTestId('run-changed')).toHaveCount(0);
  await expect(page.getByTestId('run-now')).toBeVisible();
  await expect(page.getByTestId('run-timeline')).toContainText('cargo test -p shop-api');
  await expect(page.getByTestId('run-timeline')).toContainText('pnpm build');
  await page.getByTestId('run-log').locator('summary').click();
  await expect(page.getByTestId('run-log').locator('li')).toHaveCount(3);
  await expect(page.getByTestId('run-aside')).toContainText('No decisions reported.');
  await expect(page.getByTestId('run-aside')).toContainText('No findings reported.');
  await expect(page.getByTestId('session-page')).not.toContainText('kelta');
  await expect(page.getByTestId('run-steer-slot')).toBeEmpty();
});

test('a failed run: reason, step, details, the failing check and the log of the run; 1 and 2 still act', async ({
  page,
}) => {
  await openRun(page, FAILED, true);
  await expect(page.getByTestId('failed-reason')).toHaveText('Code: cargo nextest: 2 tests failed');
  await expect(page.getByTestId('failed-step')).toHaveText('At step Code');
  await expect(page.getByTestId('failed-details')).toContainText('compared in UTC');
  await expect(page.getByTestId('failed-check-name')).toHaveText('Rust tests');
  await expect(page.getByTestId('failed-check-output').locator('li.err')).toHaveCount(2);
  await expect(page.getByTestId('failed-log').locator('li')).toHaveCount(3);
  await page.keyboard.press('1');
  await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
});

test('a failed run: Fix with Claude shows the instruction to give its session, with the failure', async ({
  page,
}) => {
  await openRun(page, FAILED, true);
  const steer = page.getByTestId('run-steer-slot');
  await expect(steer.getByRole('button')).toHaveText(['Continue', 'Fix with Claude', 'Redirect']);
  await steer.getByRole('button', { name: 'Fix with Claude' }).click();
  const text = steer.getByTestId('run-steer-text');
  await expect(text).toContainText('"from":"Code"');
  await expect(text).toContainText('cargo nextest: 2 tests failed');
  await expect(steer.getByTestId('run-steer-copy')).toContainText(
    'claude --resume 8d0f1c1e-5c43-4a43-9e57-0b7f3c1a00ff',
  );
  await steer.getByRole('button', { name: 'Close' }).click();
  await expect(steer.getByTestId('run-steer-copy')).toHaveCount(0);
  await expect(page.getByTestId('session-page')).toBeVisible();
});

test('a session that only carries a run keeps its page: no run aside', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  await page.getByTestId('home-listbox').locator(`[data-id="${SESSIONS.shopClaude}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await expect(page.getByTestId('run-aside')).toHaveCount(0);
  await expect(page.getByTestId('run-rail')).toHaveCount(0);
});

test.describe('at 1200 x 800', () => {
  test.use({ viewport: { width: 1200, height: 800 } });
  test('the aside sits under the centre and scrolls', async ({ page }) => {
    await openRun(page, FACTS);
    const aside = page.getByTestId('run-aside');
    const [a, c] = await Promise.all([aside.boundingBox(), page.getByTestId('session-centre').boundingBox()]);
    expect(a!.y).toBeGreaterThanOrEqual(c!.y + c!.height - 1);
    expect(a!.height).toBeGreaterThan(100);
    expect(await aside.evaluate((e) => getComputedStyle(e).overflowY)).toBe('auto');
  });
});

test.describe('at 1000 x 800', () => {
  test.use({ viewport: { width: 1000, height: 800 } });
  test('a Run tab holds the rail, the decisions and the findings', async ({ page }) => {
    await openRun(page, FACTS);
    await expect(page.getByTestId('run-aside')).toHaveCount(0);
    await page.getByRole('tab', { name: 'Run' }).click();
    await expect(page.getByTestId('run-rail')).toBeVisible();
    await expect(page.getByTestId('run-decisions')).toBeVisible();
    await expect(page.getByTestId('run-findings')).toBeVisible();
  });
});

test.describe('in French', () => {
  test.use({ locale: 'fr-FR' });
  test('the run page is translated', async ({ page }) => {
    await openRun(page, FACTS);
    await expect(page.getByTestId('run-decisions')).toContainText('Décisions');
    await expect(page.getByTestId('run-subject')).toContainText('Sujet');
  });
});

test.describe('forced colours', () => {
  test.use({ forcedColors: 'active' });
  test('a failed check keeps a visible border', async ({ page }) => {
    await openRun(page, FACTS);
    const failed = page.getByTestId('run-checks').locator('li.failed');
    expect(await failed.evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe('2px');
  });
});
