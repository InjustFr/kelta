import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, cssColor, selectRow } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const pane = (p: Page) => p.getByTestId('home-pane');
const listbox = (p: Page) => p.getByTestId('home-listbox');
const block = (p: Page) => pane(p).locator('.k-empty');
const specimen = (p: Page) => pane(p).getByTestId('home-specimen');
const footer = (p: Page) => p.getByTestId('key-footer');
const newWork = (p: Page) => pane(p).getByRole('button', { name: 'New work', exact: true });
const HINT = "Work you start shows up here, on its project's line.";

async function firstRun(page: Page, setupSession = false): Promise<void> {
  await page.addInitScript((setup) => {
    window.__keltaMockInit = (s) => {
      s.projects = s.projects.filter((p) => p.builtin);
      const claude = s.sessions.find((x) => x.kind.type === 'claude');
      if (setup && claude) claude.project_id = 'home';
      s.sessions = s.sessions.filter((x) => x.project_id === 'home' && x === claude);
      s.outside = [];
      s.workflowRuns = [];
    };
  }, setupSession);
  await page.goto('/');
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  await expect(pane(page)).toBeVisible();
}

const dropDiagnostics = (page: Page): Promise<void> =>
  page.evaluate(() => {
    window.__kelta!.stores.layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.filter((t) => t.id !== 'shop-t3'),
    }));
  });

async function emptyHome(page: Page): Promise<void> {
  await dropDiagnostics(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of [...mock.state.sessions]) mock.emit({ type: 'session.removed', id: s.id });
    mock.state.sessions.length = 0;
    for (const w of mock.state.work)
      mock.emit({ type: 'work.updated', work: { ...w, state: { kind: 'finished' } } });
    mock.emit({ type: 'outside.removed', id: 'out-1' });
    mock.state.workflowRuns.length = 0;
    mock.emit({ type: 'workflow.updated', run: {} as never });
  });
}

async function nothingRunning(page: Page, key = false): Promise<void> {
  await boot(page, 'macos', { home: !key });
  await emptyHome(page);
  if (key) await page.keyboard.press('Meta+0');
  else await page.getByTestId('header-home').click();
  await expect(newWork(page)).toBeFocused();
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
  await expect(page.getByRole('dialog')).toHaveCount(0);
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
  await expect(listbox(page)).not.toHaveAttribute('tabindex');
  expect(await page.getByTestId('home-list').ariaSnapshot()).not.toMatch(/^\s*- (listbox|status)\b/m);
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

test('the last row dropped under a focused listbox: focus moves to the first control, not body', async ({
  page,
}) => {
  await boot(page, 'macos', { home: true });
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of [...mock.state.sessions]) mock.emit({ type: 'session.removed', id: s.id });
    mock.state.sessions.length = 0;
    for (const w of mock.state.work)
      mock.emit({ type: 'work.updated', work: { ...w, state: { kind: 'finished' } } });
    mock.emit({ type: 'outside.removed', id: 'out-1' });
    mock.state.workflowRuns = mock.state.workflowRuns.filter((r) => r.run_id === 'wf_f6a7b8c9');
    mock.emit({ type: 'workflow.updated', run: {} as never });
  });
  await dropDiagnostics(page);
  await page.getByTestId('header-home').click();
  const failed = pane(page).locator('[id="home-row-wf_f6a7b8c9"]');
  await selectRow(page, failed);
  await expect(listbox(page)).toBeFocused();
  await page.keyboard.press('Meta+Backspace');
  await page.keyboard.press('Meta+Backspace');
  await expect(listbox(page)).not.toHaveAttribute('role');
  await expect(newWork(page)).toBeFocused();
});

test('projects, nothing running: no lane per project, the headline counts them, the projects section lists them', async ({
  page,
}) => {
  await nothingRunning(page);
  await expect(pane(page)).not.toContainText('Nothing running.');
  await expect(block(page)).toHaveCount(0);
  await expect(pane(page).getByTestId('home-headline')).toHaveCount(1);
  await expect(newWork(page)).toHaveCount(1);
  await expect(pane(page).getByTestId('home-headline')).toHaveCSS('font-stretch', '112%');
  const open = await page.evaluate(
    () => window.__kelta!.stores.projects.list.filter((p) => p.open && !p.builtin).length,
  );
  await expect(pane(page).getByTestId('home-lane')).toHaveCount(0);
  await expect(pane(page).getByTestId('home-lane-head')).toHaveCount(0);
  await expect(pane(page).getByTestId('home-headline')).toHaveText(
    `Nothing needs you. ${open} projects, no work yet.`,
  );
  await expect(page.getByTestId('home-projects').getByTestId('home-project')).toHaveCount(open);
});

test('projects, nothing running: a New work button opens the capture sheet (#798)', async ({ page }) => {
  await nothingRunning(page);
  await expect(newWork(page)).toHaveCount(1);
  const button = newWork(page);
  await expect(button).toHaveClass(/primary/);
  await button.click();
  await expect(page.getByTestId('capture')).toBeVisible();
});

test('projects, nothing running: capture opened from New work keeps its field focused once work fills Home', async ({
  page,
}) => {
  await nothingRunning(page);
  await newWork(page).click();
  const field = page.locator('#capture-text');
  await expect(field).toBeFocused();
  await page.keyboard.type('do a thing');
  await page.keyboard.press('Meta+Enter');
  await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
  await expect(listbox(page)).toHaveAttribute('role', 'listbox');
  await expect(field).toBeFocused();
});

test('first run: a specimen lane without stations under the buttons, no New work and no Move (#819)', async ({
  page,
}) => {
  await firstRun(page);
  await expect(specimen(page)).toBeVisible();
  await expect(specimen(page)).toContainText('Your first piece of work');
  await expect(specimen(page)).toContainText(HINT);
  await expect(specimen(page).getByTestId('line-track')).toHaveCount(0);
  await expect(specimen(page).getByTestId('home-specimen-stations')).toHaveCount(0);
  await expect(specimen(page).getByTestId('line-trunk')).toHaveCount(2);
  const b = (await block(page).boundingBox())!;
  const sp = (await specimen(page).boundingBox())!;
  expect(sp.y).toBeGreaterThanOrEqual(b.y + b.height);
  await expect(newWork(page)).toHaveCount(0);
  await expect(footer(page)).not.toContainText('Move');
  await expect(footer(page)).not.toContainText('New work');
});

test('projects, nothing running: the specimen below the New work button with no station names, no Move, no N in the footer (#819)', async ({
  page,
}) => {
  await nothingRunning(page);
  await expect(specimen(page)).toContainText('Your first piece of work');
  await expect(specimen(page)).toContainText(HINT);
  const sp = (await specimen(page).boundingBox())!;
  const button = (await newWork(page).boundingBox())!;
  expect(sp.y).toBeGreaterThanOrEqual(button.y + button.height);
  await expect(specimen(page).getByTestId('home-specimen-stations')).toHaveCount(0);
  await expect(newWork(page)).toHaveCount(1);
  await expect(footer(page)).not.toContainText('Move');
  await expect(footer(page)).not.toContainText('New work');
});

test('projects, nothing running: the specimen title spans the track column at 680px (#879)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 680, height: 900 });
  await nothingRunning(page);
  const title = (await specimen(page).locator('.sample .title').boundingBox())!;
  const sample = (await specimen(page).locator('.sample').boundingBox())!;
  expect(title.x + title.width).toBeGreaterThan(sample.x + sample.width / 2);
  await expect(specimen(page).getByTestId('line-track')).toHaveCount(0);
});

for (const width of [1440, 1000]) {
  test(`projects, nothing running: the specimen stands 32px or more under the New work button at ${width}px, in ink-3 (#879)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await nothingRunning(page);
    const sp = (await specimen(page).boundingBox())!;
    const button = (await newWork(page).boundingBox())!;
    expect(sp.y - (button.y + button.height)).toBeGreaterThanOrEqual(32);
    await expect(specimen(page).locator('.sample .title')).toHaveCSS(
      'color',
      await cssColor(page, 'var(--ink-3)'),
    );
  });
}

test('projects, nothing running: ⌘0 focuses New work, no listbox or status in the tree, the pane frameless (#819, #857)', async ({
  page,
}) => {
  await nothingRunning(page, true);
  await expect(newWork(page)).toBeFocused();
  await expect(newWork(page)).toHaveCSS('outline-style', 'solid');
  await expect(pane(page)).toHaveCSS('box-shadow', 'none');
  await expect(pane(page)).toHaveCSS('outline-style', 'none');
  expect(await page.getByTestId('home-list').ariaSnapshot()).not.toMatch(/^\s*- (listbox|status)\b/m);
  await expect(listbox(page)).not.toHaveAttribute('tabindex');
  await expect(block(page)).toHaveCount(0);
  await page.keyboard.press('j');
  await expect(newWork(page)).toBeFocused();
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
    for (const run of mock.state.workflowRuns) {
      Object.assign(run, { status: 'completed', outcome: 'done', ended_at_ms: Date.now() });
      mock.emit({ type: 'workflow.updated', run: structuredClone(run) } as never);
    }
  });
  await page.evaluate(() => {
    const { layout, projects, sessions } = window.__kelta!.stores;
    const claude = sessions.all.filter((s) => s.kind.type === 'claude').map((s) => s.id);
    for (const p of projects.list)
      layout.update(p.id, (l) => ({
        ...l,
        tabs: l.tabs.filter((t) => claude.some((id) => JSON.stringify(t.root).includes(id))),
      }));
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
