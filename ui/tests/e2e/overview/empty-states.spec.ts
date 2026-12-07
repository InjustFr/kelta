// Empty and first-run states (DIRECTION #570 §11, #587) on the IPC mock.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const pane = (p: Page) => p.getByTestId('overview-pane');
const block = (p: Page) => pane(p).locator('.k-empty');

/** A fresh install: Home only, no session, no run. Not `boot()`: it waits for terminals. */
async function firstRun(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__keltaMockInit = (s) => {
      s.projects = s.projects.filter((p) => p.builtin);
      s.sessions = s.sessions.filter((x) => x.project_id === 'home' && x.kind.type !== 'claude');
      s.outside = [];
      s.workflowRuns = [];
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  await expect(pane(page)).toBeVisible();
}

/** Projects, every session, outside session and run gone: Overview has nothing to list. */
async function nothingRunning(page: Page): Promise<void> {
  await boot(page, 'macos');
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of [...mock.state.sessions]) mock.emit({ type: 'session.removed', id: s.id });
    mock.state.sessions.length = 0;
    mock.emit({ type: 'outside.removed', id: 'out-1' });
    mock.state.workflowRuns.length = 0;
    mock.emit({ type: 'workflow.updated', run: {} as never });
  });
  await page.getByTestId('sidebar-overview').click();
  await expect(pane(page)).toBeFocused();
}

async function noMatch(page: Page): Promise<void> {
  await boot(page);
  await page.getByTestId('sidebar-overview').click();
  await expect(pane(page)).toBeFocused();
  await page.keyboard.press('/');
  await page.keyboard.type('zzzz-no-such-row');
  await expect(pane(page).getByText('No session matches "zzzz-no-such-row".')).toBeVisible();
}

test('first run: Overview shows Add a project to start, Add project... opens the project sheet', async ({
  page,
}) => {
  await firstRun(page);
  await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'overview');
  await expect(block(page)).toContainText('Add a project to start.');
  await expect(block(page)).toContainText(
    'Pick a folder with a git repository. Kelta finds its repos and remotes.',
  );
  await expect(block(page).locator('use[href="#i-folder-git-2"]')).toHaveCount(1);
  await expect(block(page).locator('svg.k-icon').first()).toHaveAttribute('aria-hidden', 'true');
  await expect(page.getByRole('dialog')).toHaveCount(0); // no onboarding sheet any more
  await block(page).getByRole('button', { name: 'Add project...' }).click();
  await expect(page.getByTestId('project-path')).toBeVisible();
  await page.keyboard.press('Escape');
  await block(page).getByRole('button', { name: 'Set up with Claude' }).click();
  await expect.poll(async () => (await callsOf(page, 'claude_setup')).length).toBe(1);
});

test('projects, nothing running: the open projects as rows; j then Enter opens capture on that project', async ({
  page,
}) => {
  await nothingRunning(page);
  await expect(block(page)).toContainText('Nothing running.');
  await expect(block(page)).toContainText('Press ⌘N to start Claude in a project.');
  await expect(block(page).locator('use[href="#i-radar"]')).toHaveCount(1);
  const rows = pane(page).getByTestId('overview-project');
  const open = await page.evaluate(() => window.__kelta!.stores.projects.list.filter((p) => p.open).length);
  await expect(rows).toHaveCount(open);
  const second = await rows.nth(1).getAttribute('data-project');
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('capture')).toBeVisible();
  await expect(page.locator('#capture-project')).toHaveValue(second!);
});

test('a filter with no match: No session matches, Clear filter brings the rows back', async ({ page }) => {
  await noMatch(page);
  await pane(page)
    .getByRole('button', { name: /Clear filter/ })
    .click();
  await expect(page.getByTestId('overview-row').first()).toBeVisible();
  await expect(page.getByTestId('overview-filter')).toBeHidden();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });
    const shot = async (page: Page, name: string) => {
      const path = test.info().outputPath(`overview-${name}-${colorScheme}.png`);
      await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
      await test.info().attach(`overview-${name}-${colorScheme}`, { path, contentType: 'image/png' });
    };

    test(`first run screenshot ${colorScheme}`, async ({ page }) => {
      await firstRun(page);
      await shot(page, 'first-run');
    });
    test(`nothing running screenshot ${colorScheme}`, async ({ page }) => {
      await nothingRunning(page);
      await shot(page, 'nothing-running');
    });
    test(`no match screenshot ${colorScheme}`, async ({ page }) => {
      await noMatch(page);
      await shot(page, 'no-match');
    });
  });
}
