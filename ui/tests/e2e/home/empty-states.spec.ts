// Empty and first-run states (DIRECTION #570 §11, #587) on the IPC mock.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, cssColor } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const pane = (p: Page) => p.getByTestId('home-pane');
const listbox = (p: Page) => p.getByTestId('home-listbox');
const block = (p: Page) => pane(p).locator('.k-empty');
const specimen = (p: Page) => pane(p).getByTestId('home-specimen');
const footer = (p: Page) => p.getByTestId('key-footer');
const stationNames = ['Plan', 'Build', 'Review', 'Ship', 'Done'];
const newWork = (p: Page) => pane(p).getByRole('button', { name: 'New work' });
const HINT = "Work you start shows up here, on its project's line.";

/** A fresh install: Home only, no session, no run. Not `boot()`: it waits for terminals. */
async function firstRun(page: Page, setupSession = false): Promise<void> {
  await page.addInitScript((setup) => {
    window.__keltaMockInit = (s) => {
      s.projects = s.projects.filter((p) => p.builtin);
      const claude = s.sessions.find((x) => x.kind.type === 'claude');
      if (setup && claude) claude.project_id = 'home';
      s.sessions = s.sessions.filter(
        (x) => x.project_id === 'home' && (x.kind.type !== 'claude' || x === claude),
      );
      s.outside = [];
      s.workflowRuns = [];
    };
  }, setupSession);
  await page.goto('/');
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  await expect(pane(page)).toBeVisible();
}

/** Projects, every session, outside session and run gone: Home has nothing to list. */
async function nothingRunning(page: Page, key = false): Promise<void> {
  await boot(page, 'macos');
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of [...mock.state.sessions]) mock.emit({ type: 'session.removed', id: s.id });
    mock.state.sessions.length = 0;
    mock.emit({ type: 'outside.removed', id: 'out-1' });
    mock.state.workflowRuns.length = 0;
    mock.emit({ type: 'workflow.updated', run: {} as never });
  });
  if (key) await page.keyboard.press('Meta+0');
  else await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
}

test('first run: Home shows Add a project to start, Add project... opens the project sheet', async ({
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
  await expect(block(page).locator('.title')).toHaveCSS('font-stretch', '112%');
  await expect(page.getByRole('dialog')).toHaveCount(0); // no onboarding sheet any more
  await expect(pane(page).getByTestId('home-headline')).toHaveCount(0);
  await block(page).getByRole('button', { name: 'Add project...' }).click();
  await expect(page.getByTestId('project-path')).toBeVisible();
  await page.keyboard.press('Escape');
  await block(page).getByRole('button', { name: 'Set up with Claude' }).click();
  await expect.poll(async () => (await callsOf(page, 'claude_setup')).length).toBe(1);
});

test('first run: Enter after the scan creates the project; Create project shows ⌘↩ (#798)', async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(Navigator.prototype, 'platform', { get: () => 'MacIntel' }),
  );
  await firstRun(page);
  await block(page).getByRole('button', { name: 'Add project...' }).click();
  await page.getByTestId('project-path').fill('/x/new-proj');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('project-create')).toHaveText('Create project');
  await expect(page.getByTestId('project-create')).toHaveAttribute('title', '⌘↩');
  expect(await callsOf(page, 'project_detect')).toHaveLength(1);
  await page.getByTestId('project-path').fill('/x/other-proj');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await callsOf(page, 'project_detect')).length).toBe(2);
  expect(await callsOf(page, 'project_create')).toHaveLength(0);
  await page.getByTestId('project-path').focus();
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await callsOf(page, 'project_create')).length).toBe(1);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('first run: a top-left block, Add project... and Set up with Claude as equal buttons, no ring on the pane (#768, #819)', async ({
  page,
}) => {
  await firstRun(page);
  const add = block(page).getByRole('button', { name: 'Add project...' });
  const claude = block(page).getByRole('button', { name: 'Set up with Claude' });
  expect(await claude.getAttribute('class')).toBe(await add.getAttribute('class'));
  expect((await claude.boundingBox())!.height).toBe((await add.boundingBox())!.height);
  const b = (await block(page).boundingBox())!;
  const list = (await page.getByTestId('home-list').boundingBox())!;
  expect(b.x - list.x).toBeLessThan(24);
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
  await expect(listbox(page)).toHaveAttribute('tabindex', '-1');
  await expect(add).toBeFocused();
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Tab');
  await expect(claude).toBeFocused();
  await expect(claude).toHaveCSS('outline-style', 'solid');
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
  await expect(pane(page)).toHaveCSS('outline-style', 'none');
});

test('first run: the setup session row stays on screen under the block (#768)', async ({ page }) => {
  await firstRun(page, true);
  const row = pane(page).locator('[id^="home-row-"]').first();
  await expect(row).toBeVisible();
  await expect(specimen(page)).toHaveCount(0);
  const list = (await page.getByTestId('home-list').boundingBox())!;
  const r = (await row.boundingBox())!;
  expect(r.y).toBeLessThan(list.y + list.height);
});

test('projects, nothing running: the open projects as headers; j then Enter opens capture on that project', async ({
  page,
}) => {
  await nothingRunning(page);
  await expect(pane(page)).not.toContainText('Nothing running.');
  await expect(block(page)).toHaveCount(0);
  await expect(pane(page).getByTestId('home-headline')).toHaveCount(1);
  await expect(newWork(page)).toHaveCount(1);
  await expect(pane(page).getByTestId('home-headline')).toHaveCSS('font-stretch', '112%');
  const rows = pane(page).getByTestId('home-lane-head');
  const open = await page.evaluate(
    () => window.__kelta!.stores.projects.list.filter((p) => p.open && !p.builtin).length,
  );
  await expect(rows).toHaveCount(open);
  await expect(pane(page).getByTestId('home-headline')).toHaveText(
    `Nothing needs you. ${open} projects, no work yet.`,
  );
  const second = await rows.nth(1).getAttribute('data-project');
  await page.keyboard.press('j');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('capture')).toBeVisible();
  await expect(page.locator('#capture-project')).toHaveValue(second!);
});

test('projects, nothing running: a New work button opens the capture sheet (#798)', async ({ page }) => {
  await nothingRunning(page);
  await expect(newWork(page)).toHaveCount(1);
  const button = pane(page).getByRole('button', { name: 'New work' });
  await expect(button).toHaveClass(/primary/);
  await button.click();
  await expect(page.getByTestId('capture')).toBeVisible();
});

test('first run: a specimen lane at Plan under the buttons, no New work and no Move (#819)', async ({
  page,
}) => {
  await firstRun(page);
  await expect(specimen(page)).toBeVisible();
  await expect(specimen(page)).toContainText('Your first piece of work');
  await expect(specimen(page)).toContainText(HINT);
  await expect(specimen(page).getByTestId('line-track')).toHaveAttribute('data-at', 'plan');
  await expect(specimen(page).getByTestId('line-trunk')).toHaveCount(2);
  await expect(specimen(page).getByTestId('home-specimen-stations').locator('.names > span')).toHaveText(
    stationNames,
  );
  const b = (await block(page).boundingBox())!;
  const sp = (await specimen(page).boundingBox())!;
  expect(sp.y).toBeGreaterThanOrEqual(b.y + b.height);
  await expect(newWork(page)).toHaveCount(0);
  await expect(footer(page)).not.toContainText('Move');
  await expect(footer(page)).not.toContainText('New work');
});

test('projects, nothing running: the specimen below the project headers with the five station names, one New work, no N in the footer (#819)', async ({
  page,
}) => {
  await nothingRunning(page);
  await expect(specimen(page)).toContainText('Your first piece of work');
  await expect(specimen(page)).toContainText(HINT);
  const sp = (await specimen(page).boundingBox())!;
  const last = (await pane(page).getByTestId('home-lane-head').last().boundingBox())!;
  expect(sp.y).toBeGreaterThanOrEqual(last.y + last.height);
  await expect(specimen(page).getByTestId('home-specimen-stations').locator('.names > span')).toHaveText(
    stationNames,
  );
  await expect(newWork(page)).toHaveCount(1);
  await expect(footer(page)).toContainText('Move');
  await expect(footer(page)).not.toContainText('New work');
});

test('projects, nothing running: the specimen keeps its station names at 680px (#879)', async ({ page }) => {
  await page.setViewportSize({ width: 680, height: 900 });
  await nothingRunning(page);
  const stations = specimen(page).getByTestId('home-specimen-stations');
  await expect(stations).toBeVisible();
  await expect(stations.locator('.names > span')).toHaveText(stationNames);
});

for (const width of [1440, 1000]) {
  test(`projects, nothing running: the specimen stands 32px or more under the last project head at ${width}px, in ink-3 (#879)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await nothingRunning(page);
    const sp = (await specimen(page).boundingBox())!;
    const last = (await pane(page).getByTestId('home-lane-head').last().boundingBox())!;
    expect(sp.y - (last.y + last.height)).toBeGreaterThanOrEqual(32);
    await expect(specimen(page).locator('.sample .title')).toHaveCSS(
      'color',
      await cssColor(page, 'var(--ink-3)'),
    );
  });
}

test('projects, nothing running: ⌘0, Shift+Tab, Tab draw no frame on the pane, the ring on the focused control (#819)', async ({
  page,
}) => {
  await nothingRunning(page, true);
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
  await expect(pane(page)).toHaveCSS('outline-style', 'none');
  await expect(pane(page).locator('[data-testid="home-lane-head"][aria-current="true"]')).not.toHaveCSS(
    'box-shadow',
    'none',
  );
  await page.keyboard.press('Shift+Tab');
  await expect(page.getByTestId('home-new-work')).toBeFocused();
  await expect(page.getByTestId('home-new-work')).toHaveCSS('outline-style', 'solid');
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
  await page.keyboard.press('Tab');
  await expect(listbox(page)).toBeFocused();
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
});

test('only finished work, folds collapsed: ⌘0 rings the listbox, the pane stays frameless (#819)', async ({
  page,
}) => {
  await boot(page, 'macos');
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions) {
      Object.assign(s, { lifecycle: 'exited', status: 'exited', exit_code: 0, status_at_ms: Date.now() });
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.emit({ type: 'outside.removed', id: 'out-1' });
    mock.state.workflowRuns.length = 0;
    mock.emit({ type: 'workflow.updated', run: {} as never });
  });
  await page.keyboard.press('Meta+0');
  await expect(listbox(page)).toBeFocused();
  await expect(pane(page).getByTestId('home-fold').first()).toBeVisible();
  await expect(pane(page).locator('.row')).toHaveCount(0);
  await expect(listbox(page)).not.toHaveCSS('box-shadow', 'none');
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
});

for (const width of [1440, 1000]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`${colorScheme} theme at ${width}`, () => {
      test.use({ colorScheme, viewport: { width, height: 900 } });
      const shot = async (page: Page, name: string) => {
        const path = test.info().outputPath(`home-${name}-${colorScheme}-${width}.png`);
        await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
        await test.info().attach(`home-${name}-${colorScheme}-${width}`, { path, contentType: 'image/png' });
      };

      test(`first run screenshot ${colorScheme} ${width}`, async ({ page }) => {
        await firstRun(page);
        await shot(page, 'first-run');
      });
      test(`nothing running screenshot ${colorScheme} ${width}`, async ({ page }) => {
        await nothingRunning(page);
        await shot(page, 'nothing-running');
      });
    });
  }
}
