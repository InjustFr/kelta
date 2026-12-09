// The Info drawer (#582, DIRECTION §5.2): closed by default; ⌘I and the header's Info toggle it per tab and it
// reopens open on its tab; tracker views add the stage track and the Ticket section.
import { expect, test, type Page } from '@playwright/test';

import { boot, dispatch, SESSIONS, withTracker } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const drawer = (page: Page) => page.getByTestId('info-drawer');
const infoButton = (page: Page) => page.getByTestId('view-header').getByRole('button', { name: 'Info' });
const tabRow = (page: Page, id: string) => page.locator(`[data-testid="sidebar-tab"][data-tab-id="${id}"]`);

/** A running workflow run on the shop Claude session. */
const addRun = (page: Page) =>
  page.evaluate((session) => {
    window.__keltaMock!.emit({
      type: 'workflow.updated',
      run: {
        run_id: 'wf_shop-001',
        session_id: session,
        name: 'kelta-ticket-pass',
        status: 'running',
        phases: [
          { title: 'Implement', agents: [{ id: 'i', label: 'implement-#142', done: true }] },
          { title: 'Review', agents: [{ id: 'r', label: 'review-#142', done: false }] },
        ],
        duration_ms: null,
        total_tokens: null,
        total_tool_calls: null,
        result: null,
        logs: [],
      },
    });
  }, SESSIONS.shopClaude);

test('⌘I opens and closes the drawer; it reopens open on the same tab after switching tabs', async ({
  page,
}) => {
  await boot(page, 'macos');
  await expect(drawer(page)).toHaveCount(0);
  // Outside a terminal: a focused terminal keeps its own keys.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Meta+i');
  await expect(drawer(page)).toBeVisible();
  for (const [id, word] of [
    ['info-tasks', 'Tasks'],
    ['info-files', 'Files touched'],
    ['info-runs', 'Workflow runs'],
    ['info-worktree', 'Worktree and branch'],
    ['info-model', 'Model'],
    ['info-spend', 'Spend'],
  ] as const)
    await expect(drawer(page).getByTestId(id).locator('summary')).toContainText(word);
  await expect(drawer(page).getByTestId('info-tasks').locator('summary .k-icon')).toHaveCount(1);
  await expect(drawer(page).getByTestId('work-header')).toHaveCount(0);
  await expect(drawer(page).getByTestId('story-ticket')).toHaveCount(0);

  await page.keyboard.press('Meta+i');
  await expect(drawer(page)).toHaveCount(0);
  await infoButton(page).click();
  await expect(drawer(page)).toBeVisible();

  await tabRow(page, 'billing-t1').click();
  await expect(drawer(page)).toHaveCount(0);
  await tabRow(page, 'shop-t1').click();
  await expect(drawer(page)).toBeVisible();
});

test('tracker views on: the stage track and the Ticket section', async ({ page }) => {
  await withTracker(page);
  await boot(page);
  await dispatch(page, 'info.toggle');
  await expect(drawer(page).getByTestId('work-header').getByTestId('line-track')).toBeVisible();
  const ticket = drawer(page).getByTestId('story-ticket');
  await expect(ticket).toBeVisible();
  await expect(ticket).toContainText('SHOP-142');
  await expect(ticket.locator('summary .k-icon')).toHaveCount(1);
});

// Screenshots for the PR: CHROME_SHOTS=1 pnpm exec playwright test info-drawer.spec.ts -g shots
for (const colorScheme of ['light', 'dark'] as const) {
  test(`shots: the drawer on a Claude tab with tasks and a workflow run, ${colorScheme}`, async ({
    page,
  }) => {
    test.skip(!process.env.CHROME_SHOTS, 'set CHROME_SHOTS=1 to capture the screenshots');
    await page.emulateMedia({ colorScheme });
    await boot(page, 'macos');
    await addRun(page);
    await dispatch(page, 'info.toggle');
    await expect(drawer(page).getByTestId('workflow-run')).toBeVisible();
    await page.screenshot({ path: test.info().outputPath(`info-drawer-${colorScheme}.png`) });
  });
}
