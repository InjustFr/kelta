// README screenshots (docs/images/readme/*.webp) on the mock IPC: 1440x900, dark, macOS chords, mock
// fixtures only. Needs cwebp (`brew install webp`). Skipped unless README_SHOTS=1: `cd ui && README_SHOTS=1 pnpm exec playwright test readme-shots`.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { expect, test, type Page } from '@playwright/test';

import { boot, SESSIONS, threeAttempts } from './shell/helpers';

test.skip(!process.env.README_SHOTS, 'set README_SHOTS=1 to recapture the README screenshots');
test.use({ viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
// The mock sessions start at 2026-10-09T08:00Z: pin "now" 20 minutes later so every elapsed reads in minutes.
test.beforeEach(({ page }) => page.clock.setFixedTime(new Date('2026-10-09T08:20:00Z')));

/** Screenshots the page into docs/images/readme/<name>.webp (lossless, smallest: cwebp -z 9). */
async function shoot(page: Page, name: string): Promise<void> {
  await page.mouse.move(0, 899);
  const png = test.info().outputPath(`${name}.png`);
  await page.screenshot({ path: png, animations: 'disabled', caret: 'hide' });
  const webp = fileURLToPath(new URL(`../../../docs/images/readme/${name}.webp`, import.meta.url));
  execFileSync('cwebp', ['-quiet', '-lossless', '-z', '9', '-metadata', 'none', png, '-o', webp]);
}

/** Gives the Billing Claude an MCP question and a task list, so it lands under Needs you . */
async function ask(page: Page): Promise<void> {
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    s.status = 'working';
    s.claude!.question = {
      question: 'Which ledger is the source of truth?',
      options: ['Billing DB', 'Stripe', 'Both, reconciled nightly'],
      body_html: null,
    };
    s.claude!.tasks = [
      { id: '1', title: 'Read the rounding code', state: 'completed' },
      { id: '2', title: 'Fix invoice rounding', state: 'in_progress' },
      { id: '3', title: 'Add a regression test', state: 'pending' },
    ];
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.billingClaude);
}

test('home: the open decision under the headline, every work item on its project line', async ({ page }) => {
  await boot(page, 'macos');
  await ask(page);
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('decision-panel')).toHaveAttribute('data-kind', 'question');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await shoot(page, 'home');
});

const openRow = async (page: Page, id: string): Promise<void> => {
  await page.getByTestId('header-home').click();
  await page.locator(`[data-testid="home-row"][data-id="${id}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
};

test('running: SHOP-142 session page while Claude works', async ({ page }) => {
  await boot(page, 'macos');
  await openRow(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-status')).toContainText('Working');
  await shoot(page, 'running');
});

const REVIEW = '0199a6b2-0000-7000-8000-000000000008';

test('review: a finished session with an open pull request, its diff and ship panel', async ({ page }) => {
  await boot(page, 'macos');
  await page.evaluate((id) => {
    const s = window.__keltaMock!.state.sessions.find((x) => x.id === id);
    if (s) Object.assign(s, { status: 'done', attention: 'done' });
  }, REVIEW);
  await openRow(page, REVIEW);
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
  await expect(page.getByTestId('session-ship')).toBeVisible();
  await shoot(page, 'review');
});

test('compare: three attempts side by side, attempt 2 selected', async ({ page }) => {
  await boot(page, 'macos');
  await threeAttempts(page);
  await expect(page.getByTestId('decision-panel')).toHaveAttribute('data-kind', 'keep');
  await page.waitForTimeout(300);
  await page.keyboard.press('1');
  await expect(page.getByTestId('compare-attempt')).toHaveCount(3);
  await page.keyboard.press('2');
  await expect(page.getByTestId('compare-keep')).toContainText('Keep 2');
  await shoot(page, 'compare');
});
