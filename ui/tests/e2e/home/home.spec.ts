import { expect, test, type Locator, type Page } from '@playwright/test';

import { boot, callsOf, clippedText, cssColor, selectRow, SESSIONS, toShopPage } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const FAILED = '0199a6b2-0000-7000-8000-0000000000f1';

const pane = (p: Page) => p.getByTestId('home-pane');
const listbox = (p: Page) => p.getByTestId('home-listbox');
const rowsOf = (p: Page) => p.getByTestId('home-row');
const row = (p: Page, id: string) => p.locator(`[data-testid="home-row"][data-id="${id}"]`);
const lane = (p: Page, id: string) => p.locator(`[data-testid="home-lane"][data-project="${id}"]`);
const laneIds = (p: Page, id: string) =>
  lane(p, id)
    .getByTestId('home-row')
    .evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
const laneRowIds = (p: Page) =>
  p
    .locator('[data-testid="home-lane"] [data-testid="home-row"]')
    .evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
const numbers = (text: string) => [...text.matchAll(/\d+/g)].reduce((a, m) => a + Number(m[0]), 0);

async function quietIn(page: Page, inGroup = false): Promise<string> {
  const rows = await lane(page, 'shop')
    .getByTestId('home-row')
    .evaluateAll((l) =>
      l.map((e) => ({
        id: (e as HTMLElement).dataset.id!,
        state: (e as HTMLElement).dataset.state!,
        grouped: !!e.closest('[data-testid="home-group"]'),
        terminal: (e as HTMLElement).dataset.terminal !== undefined,
      })),
    );
  return rows
    .filter(
      (r) =>
        !r.terminal &&
        r.grouped === inGroup &&
        !r.id.startsWith('wf_') &&
        !r.id.startsWith('out-') &&
        !['needs', 'turn'].includes(r.state),
    )
    .at(-1)!.id;
}

async function stationOffsets(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const svg = document.querySelector('[data-testid="home-group"] [data-testid="line-track"]')!;
    const box = svg.getBoundingClientRect();
    const w = Number(svg.getAttribute('width'));
    const x0 = w === 280 ? 28 : 20;
    const names = [
      ...svg.closest('[data-testid="home-group"]')!.querySelectorAll('[data-testid="home-group-head"] .step'),
    ];
    const pitch = (w - 2 * x0) / (names.length - 1);
    return names.map((n, k) => {
      const r = n.getBoundingClientRect();
      return r.left + r.width / 2 - (box.left + ((x0 + k * pitch) * box.width) / w);
    });
  });
}

async function addPlain(page: Page, ids: string[]): Promise<void> {
  await page.evaluate((ids) => {
    const mock = window.__keltaMock!;
    const src = mock.state.sessions.find((x) => x.id.endsWith('0001'))!;
    for (const id of ids) {
      const s = {
        ...structuredClone(src),
        id,
        title: id,
        name: id,
        work_item_id: null,
        status: 'working' as const,
      };
      mock.state.sessions.push(s);
      mock.emit({ type: 'session.updated', session: s });
    }
  }, ids);
  await expect(row(page, ids.at(-1)!)).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await listbox(page).focus();
}

async function needs(page: Page, id: string): Promise<void> {
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'needs_input', attention: 'needs_input' });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, id);
}

async function phase(page: Page, id: string, to: string): Promise<void> {
  await page.evaluate(
    ([id, to]) => {
      const mock = window.__keltaMock!;
      const r = mock.state.workflowRuns.find((x) => x.run_id === id)!;
      r.phase = to!;
      mock.emit({ type: 'workflow.updated', run: structuredClone(r) } as never);
    },
    [id, to],
  );
}

async function open(page: Page): Promise<void> {
  await boot(page, 'linux', { home: true });
  await page.evaluate(
    ([id]) => {
      const mock = window.__keltaMock!;
      const failed = {
        ...structuredClone(mock.state.sessions.find((s) => s.id.endsWith('0011'))!),
        id: id!,
        project_id: 'kelta-tools',
        name: 'migrate',
        title: 'Migrate ledger',
        exit_code: 1,
        work_item_id: null,
      };
      mock.state.sessions.push(failed);
      mock.emit({ type: 'session.updated', session: structuredClone(failed) });
      const o = {
        id: 'out-1',
        cwd: '/Users/ada/code/shop-web',
        title: 'Fix checkout',
        status: 'working' as const,
        pid: 42,
        branch: null,
        ticket: null,
        preview: 'Reading files',
        updated_at: '2026-10-09T08:00:00Z',
      };
      for (const id of ['wf_b2c3d4e5', 'wf_d4e5f6a7'])
        mock.state.workflowRuns.find((r) => r.run_id === id)!.session_uuid =
          '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a00ff';
      mock.state.outside = [o];
      mock.emit({ type: 'outside.updated', session: o });
    },
    [FAILED],
  );
  await expect(listbox(page)).toBeFocused();
}

async function pushEvents(page: Page, n: number): Promise<void> {
  await page.evaluate((n) => {
    const at = new Date().toISOString();
    const mock = window.__keltaMock!;
    for (let seq = 1; seq <= n; seq++) {
      const failed = seq === 2;
      mock.state.workEvents.push({
        seq,
        work_item_id: failed
          ? '0199a6b2-0000-7000-8000-00000000a002'
          : seq === 1
            ? '0199a6b2-0000-7000-8000-00000000a006'
            : `merged-${seq}`,
        project_id: 'billing',
        title: failed ? '4567' : '4590',
        at,
        status: failed
          ? { kind: 'failed', phase: 'gate', reason: 'tests failed' }
          : { kind: 'merged', sha: null },
        words: failed ? 'Failed at gate: tests failed' : 'Merged',
      });
    }
  }, n);
}

test('each step name in a workflow group header is centred over its node on the track', async ({ page }) => {
  await open(page);
  const offsets = await stationOffsets(page);
  expect(offsets.length).toBeGreaterThan(1);
  for (const d of offsets) expect(Math.abs(d)).toBeLessThanOrEqual(2);
});

const box = (l: Locator) => l.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);

test('rows are two lines of 52px: the name above, the line unbroken into the track (#912)', async ({
  page,
}) => {
  await open(page);
  expect(
    await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
  ).toEqual([52]);
  const wf = lane(page, 'shop').locator('[data-testid="home-row"]:has([data-testid="line-track"])').first();
  const [title, track, trunk] = await Promise.all([
    box(wf.locator('.title')),
    box(wf.getByTestId('line-track')),
    box(wf.getByTestId('line-trunk')),
  ]);
  expect(title.bottom).toBeLessThanOrEqual(track.top + 1);
  expect(Math.abs(trunk.right - track.left)).toBeLessThanOrEqual(1);
  await expect(wf.getByTestId('line-trunk')).toHaveAttribute('data-variant', 'row');
  const lead = await wf
    .getByTestId('line-trunk')
    .evaluate((e) => e.getBoundingClientRect().top + Number(e.querySelector('line')!.getAttribute('y1')));
  expect(Math.abs(lead - (track.top + track.height / 2))).toBeLessThanOrEqual(1);
});

const centres = (page: Page) => {
  const wf = lane(page, 'shop').locator('[data-testid="home-row"]:has([data-testid="line-track"])').first();
  return wf.evaluate((r) => {
    const trunk = r.querySelector('[data-testid="line-trunk"]')!;
    const track = r.querySelector('[data-testid="line-track"]')!.getBoundingClientRect();
    const title = r.querySelector('.title')!;
    return {
      trunk: trunk.getBoundingClientRect().top + Number(trunk.querySelector('line')!.getAttribute('y1')),
      track: track.top + track.height / 2,
      row: r.getBoundingClientRect(),
      title: title.getBoundingClientRect(),
      clipped: title.scrollHeight > title.clientHeight,
    };
  });
};

test('the track line sits at the trunk line, no 1px step, and the title is not clipped (#957)', async ({
  page,
}) => {
  await open(page);
  const c = await centres(page);
  expect(Math.abs(c.track - c.trunk)).toBeLessThan(0.5);
  expect(c.row.height).toBe(52);
  expect(c.title.top).toBeGreaterThanOrEqual(c.row.top);
  expect(c.clipped).toBe(false);
});

test('a plain session and a terminal draw the line across the title and track columns (#912)', async ({
  page,
}) => {
  await open(page);
  await addPlain(page, ['plain-a']);
  const plain = row(page, 'plain-a');
  await expect(plain.getByTestId('line-track')).toHaveCount(0);
  const trackCol = await page
    .getByTestId('home-group-head')
    .first()
    .locator('.steps')
    .evaluate((e) => e.getBoundingClientRect().right);
  const trunk = await box(plain.getByTestId('line-trunk'));
  expect(Math.abs(trunk.right - trackCol)).toBeLessThanOrEqual(1);
  const term = row(page, SESSIONS.shopShell);
  await expect(term).toHaveAttribute('data-terminal', 'true');
  expect(Math.abs((await box(term.getByTestId('line-trunk'))).right - trackCol)).toBeLessThanOrEqual(1);
});

test('the trunk reaches the bottom of every row, so no rule breaks it between two rows (#912)', async ({
  page,
}) => {
  await open(page);
  const pairs = await lane(page, 'shop')
    .getByTestId('home-row')
    .evaluateAll((l) =>
      l.map((e) => ({
        row: e.getBoundingClientRect().bottom,
        trunk: e.querySelector('[data-testid="line-trunk"]')!.getBoundingClientRect().bottom,
      })),
    );
  expect(pairs.length).toBeGreaterThan(1);
  for (const p of pairs) expect(p.trunk).toBeGreaterThanOrEqual(p.row);
});

test('a run whose workflow declares no steps shows its phase on line 2 and its line ends at the title column (#912)', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const r = mock.state.workflowRuns.find((x) => x.run_id === 'wf_b2c3d4e5')!;
    r.phases = [];
    mock.emit({ type: 'workflow.updated', run: structuredClone(r) } as never);
  });
  const stepless = row(page, 'wf_b2c3d4e5');
  await expect(stepless.getByTestId('line-track')).toHaveCount(0);
  const [title, phase, trunk, steps] = await Promise.all([
    box(stepless.locator('.title')),
    box(stepless.locator('.phase')),
    box(stepless.getByTestId('line-trunk')),
    page
      .getByTestId('home-group-head')
      .first()
      .locator('.steps')
      .evaluate((e) => e.getBoundingClientRect().left),
  ]);
  expect(phase.top).toBeGreaterThanOrEqual(title.bottom - 1);
  expect(Math.abs(trunk.right - steps)).toBeLessThanOrEqual(1);
});

test('the group header and the fold are informational: the trunk passes, no branch (#912)', async ({
  page,
}) => {
  await open(page);
  for (const id of ['home-group-head', 'home-fold']) {
    const trunk = pane(page).getByTestId(id).first().getByTestId('line-trunk');
    await expect(trunk).toHaveAttribute('data-variant', 'through');
    await expect(trunk.locator('path')).toHaveCount(1);
    await expect(trunk.locator('line')).toHaveCount(0);
  }
  await expect(pane(page).getByTestId('home-lane-head').first().getByTestId('line-trunk')).toHaveAttribute(
    'data-variant',
    'head',
  );
});

test('in a pane under 700px the track keeps its size and the step names stay over the stations (#912)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 680, height: 900 });
  await open(page);
  expect(await pane(page).evaluate((e) => e.getBoundingClientRect().width)).toBeLessThanOrEqual(700);
  const svg = page.locator('[data-testid="home-group"] [data-testid="line-track"]').first();
  expect((await box(svg)).width).toBe(Number(await svg.getAttribute('width')));
  for (const d of await stationOffsets(page)) expect(Math.abs(d)).toBeLessThanOrEqual(2);
});

test('a lane per open project: trunk, name, branch, counts in words; the headline counts equal the rows', async ({
  page,
}) => {
  await open(page);
  const heads = page.getByTestId('home-lane-head');
  expect(await heads.count()).toBeGreaterThan(1);
  for (const h of await heads.all()) {
    await expect(h.getByTestId('line-trunk')).toHaveCount(1);
    await expect(h.locator('.name')).not.toBeEmpty();
  }
  await expect(page.getByTestId('home-stations')).toHaveCount(0);
  await expect(
    lane(page, 'shop').locator(
      '[data-testid="home-group"][data-workflow="ticket-pass"] [data-testid="home-group-head"]',
    ),
  ).toContainText('Triage');
  await expect(
    lane(page, 'shop').locator(
      '[data-testid="home-group"][data-workflow="ticket-pass"] [data-testid="home-group-head"] .step',
    ),
  ).toHaveText(['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy']);
  await addPlain(page, ['plain-a']);
  await expect(row(page, await quietIn(page)).getByTestId('line-track')).toHaveCount(0);
  const shown = await rowsOf(page).and(page.locator(':not([data-terminal]):not([data-dormant])')).count();
  const folded = numbers((await page.getByTestId('home-fold').allTextContents()).join(' '));
  expect(numbers((await page.getByTestId('home-headline').textContent())!)).toBe(shown + folded);
});

test('a session enters Needs you; its row moves to the top of its project only after the list loses focus', async ({
  page,
}) => {
  await open(page);
  await addPlain(page, ['plain-a', 'plain-b']);
  const quiet = await quietIn(page);
  const before = await laneIds(page, 'shop');
  expect(before.indexOf(quiet)).toBeGreaterThan(0);
  await needs(page, quiet);
  await expect(row(page, quiet)).toHaveAttribute('data-state', 'needs');
  const held = await laneIds(page, 'shop');
  expect(held.filter((id) => before.includes(id))).toEqual(before.filter((id) => held.includes(id)));
  expect(held.indexOf(quiet)).toBeGreaterThan(0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await expect
    .poll(async () => {
      const now = await laneIds(page, 'shop');
      const above = now.slice(0, now.indexOf(quiet));
      const states = await Promise.all(above.map((id) => row(page, id).getAttribute('data-state')));
      return states.every((s) => s === 'needs') && now.indexOf(quiet) < before.indexOf(quiet);
    })
    .toBe(true);
});

test("J and K move the focus, Enter opens the selected row's page", async ({ page }) => {
  await open(page);
  const all = await laneRowIds(page);
  await expect(listbox(page)).toHaveAttribute('role', 'listbox');
  await expect(lane(page, 'shop')).toHaveAttribute('role', 'group');
  await expect(row(page, all[0]!)).toHaveAttribute('role', 'option');
  await expect(row(page, all[0]!)).toHaveAttribute('aria-selected', 'true');
  await expect(listbox(page)).toHaveAttribute('aria-activedescendant', `home-row-${all[0]}`);
  await page.keyboard.press('j');
  await expect(row(page, all[1]!)).toHaveAttribute('aria-selected', 'true');
  await expect(listbox(page)).toHaveAttribute('aria-activedescendant', `home-row-${all[1]}`);
  await page.keyboard.press('k');
  await expect(row(page, all[0]!)).toHaveAttribute('aria-selected', 'true');
  await expect(listbox(page)).toHaveAttribute('aria-activedescendant', `home-row-${all[0]}`);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await expect(row(page, SESSIONS.shopClaude)).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
});

test('the headline keeps the wide face at both densities; the row title stays at 100% (#865)', async ({
  page,
}) => {
  await open(page);
  const headline = page.getByTestId('home-headline');
  await expect(headline).toHaveCSS('font-stretch', '112%');
  await expect(headline).toHaveCSS('font-size', '20px');
  await expect(row(page, SESSIONS.shopClaude).locator('.title')).toHaveCSS('font-stretch', '100%');
  await page.setViewportSize({ width: 1000, height: 600 });
  await expect(headline).toHaveCSS('font-stretch', '112%');
  await expect(headline).toHaveCSS('font-size', '17px');
});

test('one click anywhere on a row opens it: title, track, status, time, an empty spot (#933)', async ({
  page,
}) => {
  await open(page);
  await expect(row(page, SESSIONS.shopClaude)).toHaveCSS('cursor', 'pointer');
  const spots = (r: Locator) => [
    r.locator('.title'),
    r.getByTestId('line-track'),
    r.locator('.status'),
    r.locator('.time'),
  ];
  const opened = page.getByTestId('session-page');
  for (const id of [SESSIONS.shopClaude, 'wf_b2c3d4e5']) {
    const r = row(page, id);
    const targets = [...spots(r), r.locator('.title')];
    for (const target of targets) {
      if ((await target.count()) === 0) continue;
      await target.first().click();
      await expect(opened).toHaveAttribute('data-id', id);
      await page.getByTestId('header-home').click();
      await expect(opened).toHaveCount(0);
    }
    await r.click({ position: { x: 4, y: 46 } });
    await expect(opened).toHaveAttribute('data-id', id);
    await page.getByTestId('header-home').click();
    await expect(opened).toHaveCount(0);
  }
  await row(page, SESSIONS.shopShell).locator('.time').click();
  await expect(
    page.locator(`[data-testid="terminal-pane"][data-session-id="${SESSIONS.shopShell}"]`),
  ).toBeVisible();
});

async function overlapMergeButton(page: Page) {
  const REVIEW = '0199a6b2-0000-7000-8000-000000000008';
  await open(page);
  await page.evaluate((id) => {
    const s = window.__keltaMock!.state.sessions.find((x) => x.id === id);
    if (s) Object.assign(s, { status: 'done', attention: 'done' });
    const w = window as unknown as { pageClicks: number };
    w.pageClicks = 0;
    document.addEventListener('click', (e) => {
      if ((e.target as Element).closest('[data-testid="session-page"]')) w.pageClicks++;
    });
  }, REVIEW);
  const title = row(page, REVIEW).locator('.title');
  await title.click();
  const merge = (await page.getByTestId('story-pr-open_pr').boundingBox())!;
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  const at = (await title.boundingBox())!;
  await page.getByTestId('home-list').evaluate(
    (l, dy) => {
      l.style.paddingBottom = '900px';
      l.scrollTop += dy;
    },
    at.y + at.height / 2 - (merge.y + merge.height / 2),
  );
  const aligned = (await title.boundingBox())!;
  expect(aligned.y).toBeLessThan(merge.y + merge.height);
  expect(aligned.y + aligned.height).toBeGreaterThan(merge.y);
  await page.evaluate(() => ((window as unknown as { pageClicks: number }).pageClicks = 0));
  return {
    REVIEW,
    title,
    position: { x: merge.x - aligned.x + 8, y: aligned.height / 2 },
    point: { x: merge.x + 8, y: merge.y + merge.height / 2 },
  };
}

const pageClicks = (page: Page) =>
  page.evaluate(() => (window as unknown as { pageClicks: number }).pageClicks);

test('a double click on a row title opens once and never clicks inside the page (#818)', async ({ page }) => {
  const { REVIEW, title, position } = await overlapMergeButton(page);
  await title.dblclick({ position });
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await expect(page.getByTestId('session-page')).toHaveCount(1);
  expect(await pageClicks(page)).toBe(0);
  expect(await callsOf(page, 'open_external')).toHaveLength(0);
});

test('a double click below a row title opens once and never clicks inside the page (#933)', async ({
  page,
}) => {
  const { REVIEW, point } = await overlapMergeButton(page);
  await page.mouse.dblclick(point.x, point.y + 14);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  expect(await pageClicks(page)).toBe(0);
});

test('a slow double click, 600 ms between its clicks, never reaches the page (#827)', async ({ page }) => {
  const { REVIEW, title, position, point } = await overlapMergeButton(page);
  await title.click({ position });
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await page.waitForTimeout(600);
  await page.evaluate(({ x, y }) => {
    document
      .elementFromPoint(x, y)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 2 }));
  }, point);
  expect(await pageClicks(page)).toBe(0);
  expect(await callsOf(page, 'open_external')).toHaveLength(0);
  await expect(page.getByTestId('session-page')).toHaveCount(1);
});

test('a triple click on a row title never reaches the page (#827)', async ({ page }) => {
  const { REVIEW, title, position } = await overlapMergeButton(page);
  await title.click({ position, clickCount: 3 });
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  expect(await pageClicks(page)).toBe(0);
  expect(await callsOf(page, 'open_external')).toHaveLength(0);
});

test('after the open, a single click on the page works (#827)', async ({ page }) => {
  const { REVIEW, title, position, point } = await overlapMergeButton(page);
  await title.click({ position });
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', REVIEW);
  await page.mouse.click(point.x, point.y);
  await expect.poll(async () => (await callsOf(page, 'open_external')).length).toBe(1);
  expect(await pageClicks(page)).toBe(1);
});

test('the listbox owns only options and groups, and an option reads its key, a space, then its title (#701)', async ({
  page,
}) => {
  await open(page);
  const stray = await listbox(page).evaluate((box) => [
    ...[...box.children].filter((e) => e.getAttribute('role') !== 'group').map((e) => e.tagName),
    ...[
      ...box.querySelectorAll(
        'button, a[href], input, select, nav, aside, header, footer, main, [role="region"], [role="navigation"]',
      ),
    ]
      .filter((e) => e.getAttribute('role') !== 'option')
      .map((e) => e.tagName),
  ]);
  expect(stray).toEqual([]);
  const keyed = rowsOf(page)
    .filter({ has: page.locator('.key') })
    .first();
  const key = (await keyed.locator('.key').textContent())!.trim();
  const title = (
    await keyed.locator('.title').evaluate((e) =>
      [...e.childNodes]
        .filter((n) => !(n as Element).classList?.contains('k-visually-hidden'))
        .map((n) => n.textContent)
        .join(''),
    )
  )
    .replace(key, '')
    .trim();
  const escape = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  await expect(keyed).toHaveAccessibleName(new RegExp(`^${escape(key)} ${escape(title)}`));
});

test('Enter on a run opens its page, its phases on the strip', async ({ page }) => {
  await open(page);
  await row(page, 'wf_b2c3d4e5').click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', 'wf_b2c3d4e5');
  await expect(page.locator('[data-testid="strip-map"] li')).toHaveCount(7);
  await expect(page.locator('[data-testid="strip-map"] li[aria-current="step"]')).toHaveText(/PR/);
});

test('done today folds into "N done today"; a click or the right arrow expands it', async ({ page }) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  const shop = lane(page, 'shop');
  const fold = shop.getByTestId('home-fold');
  const done = shop.locator('[data-state="finished"]:not([data-terminal]):not([data-dormant])');
  await expect(fold).toHaveText(/^\s*\d+ done today/);
  await expect(fold).toHaveAccessibleName(/^\d+ done today, hidden$/);
  await expect(done).toHaveCount(0);
  const n = Number(/^(\d+)/.exec((await fold.textContent())!.trim())![1]);
  await fold.click();
  await expect(done).toHaveCount(n);
  await expect(fold).toHaveAccessibleName(/^\d+ done today, shown$/);
  await fold.click();
  await expect(done).toHaveCount(0);
  await selectRow(page, shop.getByTestId('home-row').first());
  await page.keyboard.press('ArrowRight');
  await expect(done).toHaveCount(n);
});

test('a plain session that ended or was restored dormant is never "done today" (#892)', async ({ page }) => {
  await boot(page);
  const shopClaude = SESSIONS.shopClaude;
  const restored = '0199a6b2-0000-7000-8000-000000000012';
  const yesterday = '0199a6b2-0000-7000-8000-000000000011';
  await page.evaluate(
    ([a, r, y]) => {
      const mock = window.__keltaMock!;
      const patch = (id: string, over: object) => {
        const s = mock.state.sessions.find((x) => x.id === id)!;
        Object.assign(s, over);
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      };
      for (const id of [r!, y!]) {
        const project = mock.state.sessions.find((x) => x.id === id)!.project_id;
        window.__kelta!.stores.layout.update(project, (l) => ({
          ...l,
          tabs: [
            ...l.tabs,
            {
              id: `held-${id}`,
              title: 'held',
              work_item_id: null,
              root: { type: 'pane', id: `held-p-${id}`, content: { kind: 'terminal', session_id: id } },
              focused_pane: `held-p-${id}`,
              zoomed_pane: null,
              detached: false,
            },
          ],
        }));
      }
      const midnight = new Date().setHours(0, 0, 0, 0);
      patch(a!, { lifecycle: 'exited', status: 'exited', exit_code: 0, status_at_ms: Date.now() });
      patch(r!, { created_at: new Date().toISOString(), status_at_ms: null });
      patch(y!, { lifecycle: 'dormant', status_at_ms: midnight - 60_000 });
    },
    [shopClaude, restored, yesterday] as const,
  );
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  for (const f of await pane(page).getByTestId('home-fold').all()) await f.click();
  for (const id of [restored, yesterday]) await expect(row(page, id)).toHaveAttribute('data-dormant', 'true');
  await expect(page.locator(`[data-id="${shopClaude}"][data-state="finished"]`)).toHaveCount(0);
  await expect(pane(page).locator('[data-dormant] .word')).toHaveCount(0);
});

test('after a restart every open session tab is listed muted, in no count, and opens on its Resume page (#923)', async ({
  page,
}) => {
  await open(page);
  const tabs = await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const open = new Set(mock.state.projects.filter((p) => p.open).map((p) => p.id));
    return mock.state.sessions
      .filter((s) => open.has(s.project_id) && s.lifecycle === 'live')
      .map((s) => {
        Object.assign(s, { lifecycle: 'dormant', status: 'unknown', status_at_ms: null, pid: null });
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
        return { id: s.id, claude: s.kind.type === 'claude' };
      });
  });
  expect(tabs.some((x) => x.claude)).toBe(true);
  const beside = [SESSIONS.shopNvim, SESSIONS.billingNvim];
  for (const tab of tabs.filter((x) => !beside.includes(x.id as never))) {
    await expect(row(page, tab.id)).toHaveAttribute('data-dormant', 'true');
  }
  await expect(pane(page).locator('[data-dormant] .word')).toHaveCount(0);
  const shown = await rowsOf(page).and(page.locator(':not([data-terminal]):not([data-dormant])')).count();
  const folded = numbers((await page.getByTestId('home-fold').allTextContents()).join(' '));
  expect(numbers((await page.getByTestId('home-headline').textContent())!)).toBe(shown + folded);
  const claude = tabs.find((x) => x.claude)!;
  await row(page, claude.id).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', claude.id);
  await expect(page.getByTestId('session-resume')).toBeVisible();
  await expect(page.getByTestId('terminal-pane')).toHaveCount(0);
});

test('after a restart only the sessions a tab still holds are on Home, and a closed tab stays gone (#931)', async ({
  page,
}) => {
  await open(page);
  const restart = () =>
    page.evaluate(() => {
      const mock = window.__keltaMock!;
      for (const s of mock.state.sessions.filter((x) => x.lifecycle === 'live')) {
        Object.assign(s, { lifecycle: 'dormant', status: 'unknown', status_at_ms: null, pid: null });
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      }
    });
  const orphans = await page.evaluate(() => {
    const mock = window.__keltaMock!;
    return ['orphan-claude', 'orphan-shell'].map((id, i) => {
      const from = mock.state.sessions.find((s) => s.id.endsWith(i === 0 ? '0001' : '0003'))!;
      const s = { ...structuredClone(from), id, work_item_id: null };
      mock.state.sessions.push(s);
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
      return id;
    });
  });
  await restart();
  const shell = '0199a6b2-0000-7000-8000-000000000003';
  const tool = '0199a6b2-0000-7000-8000-000000000004';
  await expect(row(page, shell)).toBeVisible();
  await expect(row(page, tool)).toBeVisible();
  for (const id of orphans) await expect(row(page, id)).toHaveCount(0);

  await row(page, shell).click();
  await expect(page.getByTestId('terminal-pane')).toHaveCount(2);
  await expect(page.getByTestId('parked-banner')).toHaveCount(0);
  await page
    .locator('[data-testid="sidebar-session"][data-tab-id="shop-t2"]')
    .first()
    .click({ button: 'middle' });
  await page.getByRole('button', { name: 'Close and stop sessions' }).click();
  await page.getByTestId('header-home').click();
  await expect(row(page, shell)).toHaveCount(0);
  await expect(row(page, tool)).toHaveCount(0);
  expect((await callsOf(page, 'session_kill')).map((c) => (c.args as { id: string }).id).sort()).toEqual([
    shell,
    tool,
  ]);

  await restart();
  await expect(row(page, shell)).toHaveCount(0);
  await expect(row(page, tool)).toHaveCount(0);
});

test('a workflow with nothing running has no header, its finished runs are in the project fold (#923)', async ({
  page,
}) => {
  await open(page);
  const header = lane(page, 'shop').locator(
    '[data-testid="home-group"][data-workflow="ticket-pass"] [data-testid="home-group-head"]',
  );
  await expect(header).toHaveCount(1);
  const all = await page.evaluate(() => structuredClone(window.__keltaMock!.state.workflowRuns));
  const swap = (keep: string[]) =>
    page.evaluate(
      ([runs, keep]) => {
        const mock = window.__keltaMock!;
        mock.state.workflowRuns = runs!.filter((r) => keep!.includes(r.run_id));
        mock.emit({ type: 'workflow.updated', run: structuredClone(mock.state.workflowRuns[0]!) } as never);
      },
      [all, keep] as const,
    );
  const release = async () => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.getByTestId('header-home').hover();
  };
  await release();
  await swap(['wf_r4a7b8c9d']);
  await expect(header).toHaveCount(0);
  await expect(lane(page, 'shop').locator('.step')).toHaveCount(0);
  await expect(lane(page, 'shop').getByTestId('home-fold')).toHaveText(/1 done today/);
  await swap(['wf_r4a7b8c9d', 'wf_a1b2c3d4']);
  await expect(header).toHaveCount(1);
});

test('a completed run that ended blocked shows Failed and is not in "N done today" (#707)', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 11, 9, 12));
  await open(page);
  const blocked = row(page, 'wf_r0a7b8c9d');
  await expect(blocked).toHaveAttribute('data-state', 'failed');
  await expect(blocked).toContainText('blocked');
  await expect(row(page, 'wf_r4a7b8c9d')).toHaveCount(0);
  const done = lane(page, 'shop').locator('[data-state="finished"]');
  for (const f of await lane(page, 'shop').getByTestId('home-fold').all()) await f.click();
  await expect(done.filter({ hasText: 'Completed blocked' })).toHaveCount(0);
  await expect(done.filter({ hasText: 'Completed no-ticket' })).toHaveCount(1);
});

const DROP = 'Control+Shift+Backspace';
const HOME = 'Control+Shift+Digit0';

test('the selected row survives a visit to Settings and ⌘0', async ({ page }) => {
  await open(page);
  const all = await laneRowIds(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press('j');
  await expect(row(page, all[3]!)).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('header-settings-open').click();
  await expect(pane(page)).toHaveCount(0);
  await page.keyboard.press(HOME);
  await expect(listbox(page)).toBeFocused();
  await expect(row(page, all[3]!)).toHaveAttribute('aria-selected', 'true');
});

test('Enter on a row then ⌘0 lands back on that row', async ({ page }) => {
  await open(page);
  const all = await laneRowIds(page);
  expect(all.indexOf(SESSIONS.shopClaude)).toBeGreaterThan(0);
  await row(page, SESSIONS.shopClaude).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  await page.keyboard.press(HOME);
  await expect(listbox(page)).toBeFocused();
  await expect(row(page, SESSIONS.shopClaude)).toHaveAttribute('aria-selected', 'true');
});

test('an opened "N done today" fold stays open across Terminals and ⌘0', async ({ page }) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  const shop = lane(page, 'shop');
  const fold = shop.getByTestId('home-fold');
  const done = shop.locator('[data-state="finished"]:not([data-terminal]):not([data-dormant])');
  const n = Number(/^(\d+)/.exec((await fold.textContent())!.trim())![1]);
  await fold.click();
  await expect(fold).toHaveAttribute('aria-label', /shown$/);
  await toShopPage(page);
  await page.keyboard.press(HOME);
  await expect(fold).toHaveAttribute('aria-label', /shown$/);
  await expect(done).toHaveCount(n);
});

test('with the pointer over Home, an arriving decision moves no row until the pointer leaves', async ({
  page,
}) => {
  await open(page);
  await addPlain(page, ['plain-a', 'plain-b']);
  const quiet = await quietIn(page);
  const before = await laneIds(page, 'shop');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await row(page, before[0]!).hover();
  const ids = () => rowsOf(page).evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
  const at = await ids();
  await needs(page, quiet);
  await expect(row(page, quiet)).toHaveAttribute('data-state', 'needs');
  const held = await ids();
  expect(held).toEqual(at.filter((id) => held.includes(id)));
  await page.getByTestId('header-home').hover();
  await expect
    .poll(async () => {
      const now = await laneIds(page, 'shop');
      const above = now.slice(0, now.indexOf(quiet));
      const states = await Promise.all(above.map((id) => row(page, id).getAttribute('data-state')));
      return states.every((s) => s === 'needs') && now.indexOf(quiet) < before.indexOf(quiet);
    })
    .toBe(true);
});

const quietHome = async (page: Page, keep?: string) => {
  await boot(page);
  await page.evaluate((keep) => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude')) {
      Object.assign(s, { status: 'working', attention: 'none', exit_code: null });
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.state.workflowRuns = mock.state.workflowRuns.filter((x) => x.run_id === keep);
    window.__kelta!.stores.workflowRuns.list = [];
  }, keep);
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  await expect(page.getByTestId('decision-panel')).toHaveCount(0);
};

const rowYs = (page: Page) =>
  page
    .locator('[data-testid="home-lane"] [data-testid="home-row"]:not([data-terminal])')
    .evaluateAll((l) => l.map((e) => [(e as HTMLElement).dataset.id!, e.getBoundingClientRect().y] as const));

test('with nothing needing you, the pointer entering Home moves no row', async ({ page }) => {
  await quietHome(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
  const before = await rowYs(page);
  await row(page, before[0]![0]).hover();
  expect(await rowYs(page)).toEqual(before);
});

test('with nothing needing you, an arriving decision under the pointer opens the panel above the rows, which shift down as one block, and 1 acts on it', async ({
  page,
}) => {
  await quietHome(page);
  const first = (await rowYs(page))[0]![0];
  await row(page, first).hover();
  const before = await rowYs(page);
  const arriving = before[1]![0];
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status_at_ms: Date.now() });
    if (s.claude) {
      s.claude.question = { question: 'Arrived?', options: ['Alpha', 'Beta'], body_html: null };
      s.claude.preview = null;
    }
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, arriving);
  await expect(page.getByTestId('decision-panel')).toHaveCount(1, { timeout: 500 });
  const panelBottom = await page
    .getByTestId('decision-panel')
    .evaluate((e) => e.getBoundingClientRect().bottom);
  await expect.poll(async () => (await rowYs(page)).map(([id]) => id)).toEqual(before.map(([id]) => id));
  const after = await rowYs(page);
  const shift = after[0]![1] - before[0]![1];
  expect(shift).toBeGreaterThanOrEqual(0);
  expect(after.map(([, y]) => y - shift)).toEqual(before.map(([, y]) => y));
  for (const [, y] of after) expect(y).toBeGreaterThanOrEqual(panelBottom);
  await page.waitForTimeout(300);
  await page.keyboard.press('1');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Alpha');
});

for (const pointer of [false, true]) {
  test(`a run that failed while you were away reaches the decision panel on the next visit${pointer ? ' with the pointer resting over Home' : ''}`, async ({
    page,
  }) => {
    await boot(page);
    await page.evaluate(() => {
      const mock = window.__keltaMock!;
      for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude')) {
        Object.assign(s, { status: 'working', attention: 'none', exit_code: null });
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      }
    });
    await toShopPage(page);
    await expect(pane(page)).toHaveCount(0);
    await page.evaluate(() => {
      window.__keltaMock!.delay('workflow_runs_recent', 500);
      window.__kelta!.stores.workflowRuns.list = [];
    });
    await page.keyboard.press(HOME);
    await expect(page.getByTestId('decision-panel')).toHaveCount(0);
    await expect(listbox(page)).toBeFocused();
    if (pointer) {
      const box = (await pane(page).boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    }
    await expect(page.getByTestId('decision-panel')).toHaveCount(1);
  });
}

test('the restored selection is scrolled into view on a short window', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 420 });
  await open(page);
  const all = await laneRowIds(page);
  const last = all.at(-1)!;
  for (let i = 0; i < all.length - 1; i++) await page.keyboard.press('j');
  await expect(row(page, last)).toHaveAttribute('aria-selected', 'true');
  await page.getByTestId('header-settings-open').click();
  await page.keyboard.press(HOME);
  await expect(row(page, last)).toHaveAttribute('aria-selected', 'true');
  await expect(row(page, last)).toBeInViewport();
});

test('⌘⌫ on a row shows the inline confirm, Esc keeps it, a second ⌘⌫ drops it, U brings it back', async ({
  page,
}) => {
  await open(page);
  const shop = row(page, SESSIONS.shopClaude);
  await selectRow(page, shop);
  await page.keyboard.press(DROP);
  await expect(shop.getByTestId('inline-confirm')).toContainText('again, Esc to keep');
  await expect(shop.getByTestId('inline-confirm')).toHaveText(/^Drop /);
  await page.keyboard.press('Escape');
  await expect(shop.getByTestId('inline-confirm')).toHaveCount(0);
  await expect(shop).toBeVisible();
  await page.keyboard.press(DROP);
  await page.keyboard.press(DROP);
  await expect(shop).toHaveCount(0);
  const toasts = page.getByTestId('toasts');
  await expect(toasts).toContainText(/Dropped /);
  await expect(toasts.getByRole('button', { name: /Undo/ })).toBeVisible();
  await page.keyboard.press('u');
  await expect(shop).toBeVisible();
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);
});

test('clicking Undo on the drop toast keeps focus on the list: ArrowDown still moves the selection', async ({
  page,
}) => {
  await open(page);
  const shop = row(page, SESSIONS.shopClaude);
  await shop.click();
  await page.keyboard.press(DROP);
  await page.keyboard.press(DROP);
  await expect(shop).toHaveCount(0);
  await expect(listbox(page)).toBeFocused();
  await page.getByTestId('toasts').getByRole('button', { name: /Undo/ }).click();
  await expect(shop).toBeVisible();
  await expect(listbox(page)).toBeFocused();
  const selected = page.locator('[data-testid="home-row"][aria-selected="true"]');
  const before = await selected.getAttribute('data-id');
  await page.keyboard.press('ArrowDown');
  await expect(selected).not.toHaveAttribute('data-id', before!);
});

test('⌘⌫ drops a failed run row after the confirm; U brings it back', async ({ page }) => {
  await open(page);
  const failed = row(page, 'wf_f6a7b8c9');
  await selectRow(page, failed);
  await page.keyboard.press(DROP);
  await expect(failed.getByTestId('inline-confirm')).toContainText('again, Esc to keep');
  await page.keyboard.press(DROP);
  await expect(failed).toHaveCount(0);
  await expect(page.getByTestId('toasts')).toContainText(/Dropped /);
  await page.keyboard.press('u');
  await expect(failed).toBeVisible();
});

test('two drops within 10 s share one toast "Dropped 2"; U brings both back and no session is stopped (#813)', async ({
  page,
}) => {
  await open(page);
  for (const id of [FAILED, 'wf_f6a7b8c9']) {
    await selectRow(page, row(page, id));
    await page.keyboard.press(DROP);
    await page.keyboard.press(DROP);
    await expect(row(page, id)).toHaveCount(0);
  }
  const toasts = page.getByTestId('toasts');
  await expect(toasts).toContainText('Dropped 2');
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);
  await page.keyboard.press('u');
  await expect(row(page, FAILED)).toBeVisible();
  await expect(row(page, 'wf_f6a7b8c9')).toBeVisible();
  await expect(toasts).not.toContainText('Dropped');
  expect(await callsOf(page, 'session_kill')).toHaveLength(0);
});

test('⌘⌫ on a row that cannot be dropped says why', async ({ page }) => {
  await open(page);
  await selectRow(page, row(page, 'wf_b2c3d4e5'));
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('jump-hud')).toHaveText('Stop the run first, then drop it');
  await expect(page.getByTestId('inline-confirm')).toHaveCount(0);
});

test('a headline phrase filters the list; Esc clears it', async ({ page }) => {
  await open(page);
  const all = await rowsOf(page).count();
  const needs = pane(page).locator('[data-bucket="needs"]');
  await needs.click();
  await expect(needs).toHaveAttribute('aria-pressed', 'true');
  const states = await rowsOf(page).evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.state));
  expect(states.length).toBeGreaterThan(0);
  expect(states.every((s) => s === 'needs')).toBe(true);
  await page.keyboard.press('Escape');
  await expect(needs).toHaveAttribute('aria-pressed', 'false');
  await expect(rowsOf(page)).toHaveCount(all);
});

test('the headline is a level-1 heading; its filter buttons are named without punctuation (#857)', async ({
  page,
}) => {
  await open(page);
  const headline = page.getByTestId('home-headline');
  expect(await headline.ariaSnapshot()).toMatch(/^- heading "[^"]+" \[level=1\]/);
  await expect(pane(page).getByRole('heading', { level: 1 })).toHaveCount(1);
  const buttons = headline.getByRole('button');
  expect(await buttons.count()).toBeGreaterThan(1);
  for (const b of await buttons.all()) await expect(b).toHaveAccessibleName(/[^.,\s]$/);
  await expect(headline).toHaveText(/\.$/);
});

test('Home shows keycaps only in the footer, tooltips and menus', async ({ page }) => {
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await expect(page.getByTestId('key-footer')).toContainText('Move');
  const stray = await page
    .locator('kbd')
    .evaluateAll(
      (ks) =>
        ks.filter((k) => !k.closest('[data-testid="key-footer"], [role="tooltip"], [role="menu"]')).length,
    );
  expect(stray).toBe(0);
});

test('worst case: 80-character plain titles ellipsize across the title and track columns (440px) in compact, 200 sessions scroll without layout shift', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 800 });
  await open(page);
  const list = page.getByTestId('home-list');
  const w0 = await list.evaluate((e) => e.clientWidth);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const title = 'Refactor the payment retry pipeline so that ledger writes stay idempotent '.padEnd(
      80,
      'x',
    );
    const src = mock.state.sessions.find((x) => x.id.endsWith('0001'))!;
    for (let i = 0; i < 200; i++) {
      const s = {
        ...structuredClone(src),
        id: `w-${i}`,
        title,
        name: title,
        work_item_id: null,
        status: 'working' as const,
      };
      mock.state.sessions.push(s);
      mock.emit({ type: 'session.updated', session: s });
    }
  });
  await expect(row(page, 'w-0')).toBeVisible();
  expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  expect(
    await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
  ).toEqual([44]);
  const first = row(page, 'w-0').locator('.title');
  expect(await first.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await first.evaluate((e) => e.clientWidth)).toBeLessThanOrEqual(440);
  expect(await list.evaluate((e) => e.clientWidth)).toBe(w0);
  expect(await list.evaluate((e) => e.scrollWidth === e.clientWidth)).toBe(true);
  const header = page.getByTestId('home-headline');
  const before = await header.boundingBox();
  await list.evaluate((e) => (e.scrollTop = e.scrollHeight));
  expect(await header.boundingBox()).toEqual(before);
  expect(await list.evaluate((e) => e.clientWidth)).toBe(w0);
});

test('audit: at most 15 visible controls with one row selected', async ({ page }) => {
  await open(page);
  await page.keyboard.press('j');
  const n = await page.evaluate(() => {
    const roots = [
      document.querySelector('[data-testid="view-header"]'),
      document.querySelector('[data-testid="home-pane"]'),
    ];
    return roots
      .flatMap((r) => [
        ...(r?.querySelectorAll<HTMLElement>('button, input, select, [role="tab"], a[href]') ?? []),
      ])
      .filter(
        (e) =>
          e.offsetParent !== null &&
          !e.hasAttribute('data-lane') &&
          e.dataset.testid !== 'home-fold' &&
          !e.closest('[data-testid="home-side"]'),
      ).length;
  });
  expect(n).toBeLessThanOrEqual(15);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });
    test(`home screenshot ${colorScheme}`, async ({ page }) => {
      await open(page);
      for (const f of await page.getByTestId('home-fold').all()) await f.click();
      const path = test.info().outputPath(`home-${colorScheme}.png`);
      await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
      await test.info().attach(`home-${colorScheme}`, { path, contentType: 'image/png' });
    });
  });
}

test('since you looked: a merge and a failure while away show in words; Enter selects the lane; gone after leaving and reopening Home', async ({
  page,
}) => {
  await boot(page);
  await pushEvents(page, 2);
  await page.getByTestId('header-home').click();
  const since = page.getByTestId('home-since');
  await expect(since).toBeVisible();
  await expect(since.getByRole('heading')).toHaveText(/^Since you looked at \d\d:\d\d$/);
  const rows = since.getByTestId('home-since-row');
  await expect(rows).toHaveText([/Failed at gate\s*4567\s*Billing/, /Merged\s*4590\s*Billing/]);
  await expect(rows.first().locator('.word')).toHaveCSS('color', await cssColor(page, 'var(--fail)'));
  const failed = since.getByRole('button', { name: /Failed at gate/ });
  await failed.focus();
  await expect(failed).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('home-list').locator('[aria-selected="true"]')).toHaveCount(1);
  await expect(listbox(page)).toBeFocused();
  await page.waitForTimeout(3100);
  await toShopPage(page);
  await expect.poll(async () => (await callsOf(page, 'work_since_mark')).at(-1)?.args).toEqual({ seq: 2 });
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  await expect(since).toHaveCount(0);
  await expect(page.getByTestId('home-since-line')).toHaveCount(0);
});

test('since you looked: a 332px column at 1440x900; at 1100x720 one line under the headline that expands above the lanes', async ({
  page,
}) => {
  await boot(page);
  await pushEvents(page, 10);
  await page.getByTestId('header-home').click();
  const since = page.getByTestId('home-since');
  const line = page.getByTestId('home-since-line');
  await expect(since).toBeVisible();
  await expect(line).toBeHidden();
  expect((await page.getByTestId('home-side').boundingBox())!.width).toBe(332);
  await expect(since.getByTestId('home-since-row')).toHaveCount(8);
  await expect(since.getByTestId('home-since-more')).toHaveText('and 2 more');
  await since.getByTestId('home-since-more').click();
  await expect(since.getByTestId('home-since-row')).toHaveCount(10);
  await expect(since.getByTestId('home-since-row').nth(8)).toBeFocused();
  await page.setViewportSize({ width: 1100, height: 720 });
  await expect(since).toBeHidden();
  await expect(line).toHaveText(/^Since \d\d:\d\d: 9 merged, 1 failed\s*$/);
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  const compact = page.getByTestId('home-since-compact');
  await expect(compact.getByTestId('home-since-row').first()).toBeVisible();
  expect((await compact.boundingBox())!.y).toBeLessThan(
    (await page.getByTestId('home-list').boundingBox())!.y,
  );
});

test('since you looked: still a 332px column at 1440x680', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 680 });
  await boot(page);
  await pushEvents(page, 2);
  await page.getByTestId('header-home').click();
  const since = page.getByTestId('home-since');
  await expect(since).toBeVisible();
  await expect(page.getByTestId('home-since-line')).toBeHidden();
  expect((await page.getByTestId('home-side').boundingBox())!.width).toBe(332);
  expect(
    await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
  ).toEqual([44]);
});

test('since you looked: a finished or failed work that left Home never resumes', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const at = new Date().toISOString();
    const patch = (suffix: string, state: unknown, pr_url: string | null) => {
      const w = mock.state.work.find((x) => x.id.endsWith(suffix))!;
      Object.assign(w, { state, pr_url });
      mock.emit({ type: 'work.updated', work: structuredClone(w) });
    };
    patch('a006', { kind: 'finished' }, null);
    patch('a008', { kind: 'failed', step: 'gate', message: 'tests failed' }, 'https://example.test/pr/86');
    const event = (seq: number, suffix: string, status: object, words: string) =>
      mock.state.workEvents.push({
        seq,
        work_item_id: `0199a6b2-0000-7000-8000-00000000${suffix}`,
        project_id: 'billing',
        title: suffix,
        at,
        status,
        words,
      } as never);
    event(1, 'a006', { kind: 'released', tag: 'v1' }, 'Released');
    event(2, 'a008', { kind: 'failed', phase: 'gate', reason: 'r' }, 'Failed');
  });
  await page.getByTestId('header-home').click();
  const rows = page.getByTestId('home-since').getByTestId('home-since-row');
  await rows.filter({ hasText: 'Released' }).click();
  await expect(page.getByTestId('toasts')).toContainText('no pull request');
  await page.evaluate(() =>
    window.__kelta!.stores.toasts.list.forEach((e) => window.__kelta!.stores.toasts.dismiss(e.id)),
  );
  await rows.filter({ hasText: 'Failed at gate' }).click();
  await expect.poll(async () => (await callsOf(page, 'open_external')).length).toBe(1);
  expect(await callsOf(page, 'work_resume')).toHaveLength(0);
});

test('since you looked: Esc folds the expanded line first, a second Esc stays on Home', async ({ page }) => {
  await boot(page);
  await pushEvents(page, 2);
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.getByTestId('header-home').click();
  const line = page.getByTestId('home-since-line');
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Escape');
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await expect(pane(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(pane(page)).toBeVisible();
});

test('since you looked: with a lane row focused, Esc folds the expanded line and Enter opens the lane', async ({
  page,
}) => {
  await boot(page);
  await pushEvents(page, 2);
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.getByTestId('header-home').click();
  const line = page.getByTestId('home-since-line');
  await line.click();
  await expect(line).toHaveAttribute('aria-expanded', 'true');
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await expect(listbox(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await expect(listbox(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
});

test('since you looked: a visit with nothing new still records the looked-at time', async ({ page }) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  await expect.poll(async () => (await callsOf(page, 'work_since')).length).toBeGreaterThan(0);
  await toShopPage(page);
  await expect.poll(() => page.evaluate(() => localStorage.getItem('kelta.since.v1'))).not.toBeNull();
  expect(await callsOf(page, 'work_since_mark')).toHaveLength(0);
});

test('since you looked: Esc from a focused row folds the line and keeps page keys on Home', async ({
  page,
}) => {
  await boot(page);
  await pushEvents(page, 2);
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.getByTestId('header-home').click();
  const line = page.getByTestId('home-since-line');
  await line.click();
  await page.getByTestId('home-since-compact').getByTestId('home-since-row').first().focus();
  await page.keyboard.press('Escape');
  await expect(line).toHaveAttribute('aria-expanded', 'false');
  await expect(line).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(pane(page)).toBeVisible();
});

test('since you looked: leaving Home within 3 s with the line collapsed marks nothing and keeps the line', async ({
  page,
}) => {
  await boot(page);
  await pushEvents(page, 2);
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.getByTestId('header-home').click();
  const line = page.getByTestId('home-since-line');
  await expect(line).toHaveText(/^Since \d\d:\d\d: 1 merged, 1 failed\s*$/);
  await toShopPage(page);
  await page.getByTestId('header-home').click();
  await expect(line).toBeVisible();
  expect(await callsOf(page, 'work_since_mark')).toHaveLength(0);
});

test('since you looked: a CI failure counts in the line, failures in the fail colour', async ({ page }) => {
  await boot(page);
  await pushEvents(page, 2);
  await page.evaluate(() => {
    window.__keltaMock!.state.workEvents.push({
      seq: 3,
      work_item_id: 'ci-3',
      project_id: 'billing',
      title: '4600',
      at: new Date().toISOString(),
      status: { kind: 'review_ready', pr: 9, url: 'https://example.test/pr/9', ci: 'failure' },
      words: 'PR opened',
    } as never);
  });
  await page.setViewportSize({ width: 1100, height: 720 });
  await page.getByTestId('header-home').click();
  const line = page.getByTestId('home-since-line');
  await expect(line).toHaveText(/^Since \d\d:\d\d: 1 merged, 1 failed, 1 CI failing\s*$/);
  const fail = await cssColor(page, 'var(--fail)');
  await expect(line.getByText('1 failed')).toHaveCSS('color', fail);
  await expect(line.getByText('1 CI failing')).toHaveCSS('color', fail);
  await line.click();
  const word = page.getByTestId('home-since-compact').getByText('Failed at gate');
  expect(await word.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

type MotionCount = { vt: number; animate: number };

const running = (p: Page) => p.evaluate(() => document.getAnimations().length);

async function countMotion(p: Page): Promise<void> {
  await p.addInitScript(() => {
    const w = window as unknown as { __motion: MotionCount; __hold?: number };
    w.__motion = { vt: 0, animate: 0 };
    const vt = Document.prototype.startViewTransition;
    Document.prototype.startViewTransition = function (
      this: Document,
      ...a: Parameters<Document['startViewTransition']>
    ) {
      w.__motion.vt++;
      const t = vt.apply(this, a);
      if (w.__hold !== undefined)
        void t.ready.then(() =>
          document.getAnimations().forEach((x) => {
            x.pause();
            x.currentTime = w.__hold!;
          }),
        );
      return t;
    };
    const an = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, ...a: Parameters<Element['animate']>) {
      w.__motion.animate++;
      const x = an.apply(this, a);
      if (w.__hold !== undefined) {
        x.pause();
        x.currentTime = w.__hold;
      }
      return x;
    };
  });
}

const hold = (p: Page, ms: number) =>
  p.evaluate((ms) => {
    (window as unknown as { __hold?: number }).__hold = ms;
  }, ms);

const release = (p: Page) =>
  p.evaluate(() => {
    delete (window as unknown as { __hold?: number }).__hold;
    document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
      .forEach((a) => a.finish());
  });

const pulses = (p: Page, within = 'body') =>
  p.evaluate(
    (within) =>
      document.getAnimations().flatMap((a) => {
        const e = a.effect as KeyframeEffect | null;
        return e?.target instanceof Element &&
          e.target.classList.contains('pulse') &&
          e.target.closest(within)
          ? [[e.getTiming().duration, e.getTiming().iterations]]
          : [];
      }),
    within,
  );

const motionCount = (p: Page) => p.evaluate(() => (window as unknown as { __motion: MotionCount }).__motion);

test('a decision arriving runs exactly one pulse: one iteration of 900 ms, then nothing (#662)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  const quiet = await quietIn(page, true);
  await needs(page, quiet);
  await expect(row(page, quiet).getByTestId('line-track')).toHaveAttribute('data-state', 'needs');
  await expect.poll(() => pulses(page)).toEqual([[900, 1]]);
  await expect.poll(() => pulses(page)).toEqual([]);
});

test('a decision arriving with the pointer over Home runs one pulse, not two (#734)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await quietHome(page, 'wf_a1b2c3d4');
  const first = (await laneRowIds(page))[0]!;
  await row(page, first).hover();
  const arriving = SESSIONS.shopClaude;
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status_at_ms: Date.now() });
    if (s.claude) {
      s.claude.question = { question: 'Arrived?', options: ['Alpha', 'Beta'], body_html: null };
      s.claude.preview = null;
    }
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, arriving);
  await expect(page.getByTestId('decision-panel')).toHaveCount(1);
  await expect.poll(() => pulses(page)).toEqual([[900, 1]]);
  await expect.poll(() => pulses(page)).toEqual([]);
});

test('⌘K and the New sheet open with no animation, motion on (#662)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await boot(page, 'macos');
  await page.getByTestId('header-home').click();
  await expect(listbox(page)).toBeFocused();
  await expect.poll(() => running(page)).toBe(0);
  await page.keyboard.press('Meta+K');
  await page.getByTestId('palette').waitFor();
  expect(await running(page)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('palette')).toHaveCount(0);
  await page.keyboard.press('Meta+N');
  await expect(page.getByTestId('capture')).toBeVisible();
  expect(await running(page)).toBe(0);
});

test('Enter grows the row into its page and Esc lands on the same row, through one view transition each (#662)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await countMotion(page);
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  expect((await motionCount(page)).vt).toBe(1);
  await page.keyboard.press('Escape');
  await expect(listbox(page)).toBeFocused();
  await expect(listbox(page)).toHaveAttribute('aria-activedescendant', `home-row-${SESSIONS.shopClaude}`);
  await expect(row(page, SESSIONS.shopClaude)).toHaveAttribute('aria-selected', 'true');
  expect((await motionCount(page)).vt).toBe(2);
});

const SNAPSHOTS = /^::view-transition-(old|new)\((root|k-page)\)$/;

async function expectFrame(page: Page, held: number): Promise<void> {
  await expect
    .poll(() =>
      page.evaluate(
        ([src, held]) => {
          const re = new RegExp(src as string);
          const html = document.documentElement;
          const css = (pseudo: string) => getComputedStyle(html, pseudo);
          const group = css('::view-transition-group(k-morph)').height;
          const pseudo = document.getAnimations().filter((a) => (a.effect as KeyframeEffect).pseudoElement);
          return {
            held: pseudo.every((a) => a.playState === 'paused' && a.currentTime === held),
            animated: pseudo.flatMap((a) => {
              const name = (a.effect as KeyframeEffect).pseudoElement ?? '';
              return re.test(name) ? [[name, (a as CSSAnimation).animationName]] : [];
            }),
            page: [
              css('::view-transition-new(k-page)').opacity,
              css('::view-transition-new(k-page)').mixBlendMode,
            ],
            morph: ['old', 'new'].map((w) => {
              const c = css(`::view-transition-${w}(k-morph)`);
              return [c.objectFit, c.height === group];
            }),
          };
        },
        [SNAPSHOTS.source, held] as const,
      ),
    )
    .toEqual({
      held: true,
      animated: [['::view-transition-old(k-page)', 'k-dim']],
      page: ['1', 'normal'],
      morph: [
        ['none', true],
        ['none', true],
      ],
    });
}

test('opening a lane: at 40 ms only the old page dims, the new page is drawn whole, the track is cropped not scaled (#734)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await countMotion(page);
  await open(page);
  await row(page, SESSIONS.shopClaude).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('strip-map')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(listbox(page)).toBeFocused();
  await expect.poll(() => running(page)).toBe(0);
  await hold(page, 40);
  await page.keyboard.press('Enter');
  await expectFrame(page, 40);
  await release(page);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  await hold(page, 40);
  await page.keyboard.press('Escape');
  await expectFrame(page, 40);
  await release(page);
  await expect(listbox(page)).toBeFocused();
});

async function gateSessionPage(page: Page): Promise<() => void> {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  await page.route('**/views/session/SessionPage.svelte*', async (route) => {
    await gate;
    await route.continue();
  });
  return open;
}

const loading = (p: Page) => p.getByTestId('global-host').getByRole('status', { name: 'Loading' });

test('the first lane open morphs even while the session page is still loading (#841)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const arrive = await gateSessionPage(page);
  await countMotion(page);
  await page.clock.install();
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  await hold(page, 40);
  await page.clock.pauseAt(Date.now() + 60_000);
  expect((await motionCount(page)).vt).toBe(0);
  await page.keyboard.press('Enter');
  arrive();
  await expectFrame(page, 40);
  await release(page);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
});

test('the first lane open with reduced motion shows the page or its spinner at once, not after the chunk (#847)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const arrive = await gateSessionPage(page);
  await open(page);
  await row(page, SESSIONS.shopClaude).click();
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(loading(page)).toBeVisible({ timeout: 100 });
  arrive();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
});

test('the first lane open with motion on starts its transition at once and falls back to the fade when the chunk is late (#847)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const arrive = await gateSessionPage(page);
  await countMotion(page);
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await motionCount(page)).vt, { timeout: 300 }).toBe(1);
  await expect(loading(page)).toBeVisible();
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  arrive();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
});

async function expectNoGap(page: Page, svg: string, mark: string): Promise<void> {
  const g = await page.evaluate(
    ([svg, mark]) => {
      const root = document.querySelector(svg!)!;
      const rect = (s: string) => root.querySelector(s)!.getBoundingClientRect();
      const t = rect('.trail');
      const d = rect('.ahead');
      const m = rect(mark!);
      return {
        gap: d.left - t.right,
        ride: (m.left + m.right) / 2 - t.right,
        opacity: getComputedStyle(root.querySelector('.mark')!).opacity,
      };
    },
    [svg, mark],
  );
  expect(Math.abs(g.gap)).toBeLessThan(1);
  expect(Math.abs(g.ride)).toBeLessThan(1);
  expect(g.opacity).toBe('1');
}

test('a phase completes on Home: no gap between the solid and the dashed line, the disc rides the head (#734)', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await countMotion(page);
  await open(page);
  const track = row(page, SESSIONS.shopClaude).getByTestId('line-track');
  await expect(track).toHaveAttribute('data-at', '1');
  await expect(track).toHaveAttribute('data-station', 'Spec');
  await hold(page, 210);
  await phase(page, 'wf_a1b2c3d4', 'Code');
  await expect(track).toHaveAttribute('data-at', '2');
  await expect(track).toHaveAttribute('data-station', 'Code');
  await expectNoGap(
    page,
    `[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"] [data-testid="line-track"]`,
    '.train',
  );
  await release(page);
});

test('a phase completes on the page: the strip draws the same way (#734)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await countMotion(page);
  await open(page);
  await row(page, SESSIONS.shopClaude).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  await expect.poll(() => running(page)).toBe(0);
  await hold(page, 210);
  await phase(page, 'wf_a1b2c3d4', 'Code');
  await expect(page.locator('[data-testid="strip-map"] li[aria-current="step"]')).toHaveText(/Code/);
  await expectNoGap(page, '[data-testid="strip-map"] svg', '.disc');
  await release(page);
});

test('a decision arriving on the page pulses the strip lamp once (#734)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  const quiet = await quietIn(page, true);
  await row(page, quiet).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeVisible();
  await expect.poll(() => running(page)).toBe(0);
  await needs(page, quiet);
  await expect.poll(() => pulses(page, '[data-testid="strip-map"]')).toEqual([[900, 1]]);
  await expect.poll(() => pulses(page, '[data-testid="strip-map"]')).toEqual([]);
});

test('the next decision landing in the panel pulses its lamp once (#734)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  await expect(listbox(page)).toBeFocused();
  const panel = page.getByTestId('decision-panel');
  const first = await panel.getAttribute('data-id');
  await expect.poll(() => running(page)).toBe(0);
  await page.keyboard.press('Space');
  await expect(panel).not.toHaveAttribute('data-id', first!);
  const next = (await panel.getAttribute('data-id'))!;
  await expect(row(page, next).getByTestId('line-track')).toHaveAttribute('data-state', 'needs');
  await expect.poll(() => pulses(page, `[data-testid="home-lane"] [data-id="${next}"]`)).toEqual([[900, 1]]);
});

test('with reduced motion, opening a lane and Esc run no animation (#662)', async ({ page }) => {
  await countMotion(page);
  await open(page);
  await row(page, SESSIONS.shopClaude).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SESSIONS.shopClaude);
  expect(await running(page)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(listbox(page)).toBeFocused();
  await expect(listbox(page)).toHaveAttribute('aria-activedescendant', `home-row-${SESSIONS.shopClaude}`);
  expect(await running(page)).toBe(0);
  await phase(page, 'wf_a1b2c3d4', 'Code');
  await needs(page, await quietIn(page, true));
  await expect(row(page, SESSIONS.shopClaude).getByTestId('line-track')).toHaveAttribute('data-at', '2');
  expect(await running(page)).toBe(0);
  expect(await motionCount(page)).toEqual({ vt: 0, animate: 0 });
});

test('holding J moves the focus and runs no animation (#662)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await open(page);
  const all = await laneRowIds(page);
  await expect.poll(() => running(page)).toBe(0);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.down('j');
    expect(await running(page)).toBe(0);
  }
  await page.keyboard.up('j');
  await expect(row(page, all[4]!)).toHaveAttribute('aria-selected', 'true');
});

test.describe('compact at 900x600', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('the track line sits at the trunk line, no 1px step, and the title is not clipped (#957)', async ({
    page,
  }) => {
    await open(page);
    const c = await centres(page);
    expect(Math.abs(c.track - c.trunk)).toBeLessThan(0.5);
    expect(c.row.height).toBe(44);
    expect(c.title.top).toBeGreaterThanOrEqual(c.row.top - 1);
    expect(c.clipped).toBe(false);
  });

  test('30 items: at least 6 lanes in view, 44px rows, no view header, the headline at the top, nothing cut', async ({
    page,
  }) => {
    await open(page);
    await page.evaluate(() => {
      const mock = window.__keltaMock!;
      const src = mock.state.sessions.find((x) => x.id.endsWith('0001'))!;
      for (let i = 0; i < 30; i++) {
        const s = {
          ...structuredClone(src),
          id: `c-${i}`,
          title: `Item ${i}`,
          name: `Item ${i}`,
          work_item_id: null,
          status: 'working' as const,
        };
        mock.state.sessions.push(s);
        mock.emit({ type: 'session.updated', session: s });
      }
    });
    await expect(row(page, 'c-29')).toBeAttached();
    await expect(page.getByTestId('view-header')).toBeHidden();
    expect((await page.getByTestId('home-headline').boundingBox())!.y).toBeLessThanOrEqual(60);
    const inView = await page.getByTestId('home-list').evaluate((list) => {
      const box = list.getBoundingClientRect();
      return [...list.querySelectorAll('[data-lane]')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.top >= box.top && r.bottom <= box.bottom;
      }).length;
    });
    expect(inView).toBeGreaterThanOrEqual(6);
    expect(
      await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
    ).toEqual([44]);
    for (const d of await stationOffsets(page)) expect(Math.abs(d)).toBeLessThanOrEqual(2);
    await expect(page.getByTestId('home-stations')).toHaveCount(0);
    expect(await clippedText(page, 'home-pane')).toEqual([]);
  });
});

test('at 1100x720 the key footer drops row keys from the end, never New work or Find work', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  const footer = page.getByTestId('key-footer');
  await expect(footer).toContainText('Move');
  const clipped = await footer.evaluate((f) => {
    const box = f.getBoundingClientRect();
    return [...f.querySelectorAll<HTMLElement>('.item:not([hidden])')]
      .filter((i) => {
        const r = i.getBoundingClientRect();
        return r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom;
      })
      .map((i) => i.textContent);
  });
  expect(clipped).toEqual([]);
  const shown = footer.locator('.item:not([hidden])');
  await expect(shown.filter({ hasText: 'New work' })).toHaveCount(1);
  await expect(shown.filter({ hasText: 'Find work' })).toHaveCount(1);
});

test('⌘↩ on Home opens New work, no ticket hint (#877)', async ({ page }) => {
  await open(page);
  await page.keyboard.press('Control+Shift+Enter');
  await expect(page.getByTestId('capture')).toBeVisible();
  await expect(page.getByTestId('toasts')).not.toContainText('Select a ticket');
});

test('T on a row opens its terminal; the footer lists T and Esc (#877)', async ({ page }) => {
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  const footer = page.getByTestId('key-footer');
  await expect(footer).toContainText('Open terminal');
  await expect(footer).toContainText('Back');
  await page.keyboard.press('t');
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(
    page.locator(
      '[data-testid="workspace"][data-project-id="shop"] [data-testid="pane"][data-focused="true"]',
    ),
  ).toHaveCount(1);
});

test('a failed run a newer run of its ticket replaced is not on Home nor in the failed count (#891)', async ({
  page,
}) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  const failed = page.locator('[data-testid="home-headline"] [data-bucket="failed"]');
  const was = Number(/^(\d+) /.exec((await failed.textContent()) ?? '')?.[1]);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const f = mock.state.workflowRuns.find((r) => r.run_id === 'wf_f6a7b8c9')!;
    const old = {
      ...structuredClone(f),
      run_id: 'wf_superseded',
      started_at_ms: f.started_at_ms - 3_600_000,
    };
    mock.state.workflowRuns = [...mock.state.workflowRuns, old];
    window.__kelta!.stores.workflowRuns.list = structuredClone(mock.state.workflowRuns);
  });
  await expect(row(page, 'wf_f6a7b8c9')).toHaveCount(1);
  await expect(row(page, 'wf_superseded')).toHaveCount(0);
  await expect(failed).toHaveText(new RegExp(`^${was} `));
});

const side = (p: Page) => p.getByTestId('home-side');

test('terminal rows: a live shell and nvim show their kind word, no track, no count; Enter reveals the pane (#893)', async ({
  page,
}) => {
  await open(page);
  const headline = await page.getByTestId('home-headline').textContent();
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const base = mock.state.sessions.find((x) => x.id.endsWith('0002'))!;
    const own = { ...structuredClone(base), id: 'term-nvim', work_item_id: null };
    const shell = {
      ...structuredClone(base),
      id: 'term-shell',
      name: 'zsh',
      title: null,
      kind: { type: 'shell' as const },
      work_item_id: null,
    };
    for (const s of [own, shell]) {
      mock.state.sessions.push(s);
      mock.emit({ type: 'session.updated', session: s });
    }
  });
  const shell = row(page, 'term-shell');
  const nvim = row(page, 'term-nvim');
  await expect(shell.locator('.kind')).toHaveText('Terminal');
  await expect(nvim.locator('.kind')).toHaveText('nvim');
  for (const r of [shell, nvim]) {
    await expect(r).toHaveAttribute('data-terminal', 'true');
    await expect(r.getByTestId('line-track')).toHaveCount(0);
  }
  await expect(page.getByTestId('home-headline')).toHaveText(headline!);
  await selectRow(page, shell);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(
    page.locator(
      '[data-testid="workspace"][data-project-id="shop"] [data-testid="pane"][data-focused="true"]',
    ),
  ).toHaveCount(1);
});

test('a project with nothing open has no lane, and still a row in the projects section (#893)', async ({
  page,
}) => {
  await open(page);
  await expect(lane(page, 'shop')).toHaveCount(1);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions.filter((x) => x.project_id === 'shop'))
      mock.emit({ type: 'session.removed', id: s.id });
    mock.state.sessions = mock.state.sessions.filter((x) => x.project_id !== 'shop');
    mock.state.workflowRuns = mock.state.workflowRuns.filter((r) => r.project_id !== 'shop');
    mock.emit({ type: 'outside.removed', id: 'out-1' });
    window.__kelta!.stores.workflowRuns.list = structuredClone(mock.state.workflowRuns);
    window.__kelta!.stores.layout.update('shop', (l) => ({ ...l, tabs: [], active_tab: null }));
  });
  await expect(lane(page, 'shop')).toHaveCount(0);
  await expect(page.locator('[data-testid="home-lane-head"][data-project="shop"]')).toHaveCount(0);
  await expect(page.getByTestId('home-projects').locator('[data-project="shop"]')).toHaveCount(1);
});

test('the right column holds Since you looked when there are events, then New work, then Projects (#893)', async ({
  page,
}) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  const order = () =>
    side(page).evaluate((aside) =>
      [...aside.children]
        .filter((e) => (e as HTMLElement).offsetParent !== null)
        .map((e) => (e as HTMLElement).dataset.testid),
    );
  expect(await order()).toEqual(['home-new-work-panel', 'home-projects']);
  expect((await side(page).boundingBox())!.width).toBe(332);
  await toShopPage(page);
  await pushEvents(page, 2);
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('home-since')).toBeVisible();
  expect(await order()).toEqual(['home-since', 'home-new-work-panel', 'home-projects']);
});

test('the New work panel starts work in the project of the selected row, its keys stay text (#893)', async ({
  page,
}) => {
  await open(page);
  const project = page.locator('#home-capture-project');
  const field = page.locator('#home-capture-text');
  const plain = (id: string) =>
    lane(page, id).locator('[data-testid="home-row"]:not([data-terminal])').first();
  await selectRow(page, plain('billing'));
  await expect(project).toHaveValue('billing');
  await selectRow(page, plain('shop'));
  await expect(project).toHaveValue('shop');
  const before = await laneIds(page, 'shop');
  await field.click();
  await page.keyboard.type('jk');
  await expect(field).toHaveValue('jk');
  await expect(listbox(page)).not.toBeFocused();
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('Speed up search');
  await page.keyboard.press('Control+Enter');
  await expect(page.getByTestId('home-capture-log-line')).toHaveCount(1);
  await expect(field).toHaveValue('');
  await expect(field).toBeFocused();
  await expect.poll(async () => (await laneIds(page, 'shop')).length).toBeGreaterThan(before.length);
  await page.keyboard.press('Escape');
  await expect(listbox(page)).toBeFocused();
});

test('with the panel on Home, N opens the sheet alone: one capture, one field, no id collision (#893)', async ({
  page,
}) => {
  await boot(page, 'macos');
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('home-new-work-panel')).toBeVisible();
  await page.keyboard.press('Meta+N');
  await expect(page.getByTestId('capture')).toHaveCount(1);
  await expect(page.locator('#capture-text')).toHaveCount(1);
  await expect(page.locator('#capture-text')).toBeFocused();
  await expect(page.getByTestId('home-capture')).toHaveCount(1);
});

test('the projects section starts Claude or a terminal in a project, or puts it in the panel (#893)', async ({
  page,
}) => {
  await open(page);
  const mine = page.getByTestId('home-projects').locator('[data-project="billing"]');
  await mine.getByRole('button', { name: /^Claude in / }).click();
  await expect.poll(async () => (await callsOf(page, 'session_spawn_template')).length).toBe(1);
  expect((await callsOf(page, 'session_spawn_template'))[0]!.args).toMatchObject({
    project_id: 'billing',
    template_id: 'claude',
    placement: 'new_tab',
  });
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(
    page.locator(
      '[data-testid="workspace"][data-project-id="billing"] [data-testid="pane"][data-focused="true"]',
    ),
  ).toHaveCount(1);
  await page.getByTestId('header-home').click();
  await mine.getByRole('button', { name: /^Terminal in / }).click();
  await expect.poll(async () => (await callsOf(page, 'session_spawn_template')).length).toBe(2);
  expect((await callsOf(page, 'session_spawn_template'))[1]!.args).toMatchObject({
    project_id: 'billing',
    template_id: 'shell',
  });
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByTestId('header-home').click();
  await page
    .getByTestId('home-projects')
    .locator('[data-project="shop"]')
    .getByRole('button', { name: /^New work in / })
    .click();
  await expect(page.locator('#home-capture-project')).toHaveValue('shop');
  await expect(page.locator('#home-capture-text')).toBeFocused();
});

test('at 1100px the column collapses: the projects list sits under the lanes and opens the sheet (#893)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 720 });
  await open(page);
  await expect(page.getByTestId('home-new-work-panel')).toBeHidden();
  await expect(page.getByTestId('home-projects')).toBeHidden();
  const below = page.getByTestId('home-projects-below');
  await expect(below).toBeVisible();
  const last = (await page.getByTestId('home-lane').last().boundingBox())!;
  expect((await below.boundingBox())!.y).toBeGreaterThanOrEqual(last.y + last.height);
  await below
    .locator('[data-project="billing"]')
    .getByRole('button', { name: /^New work in / })
    .click();
  await expect(page.locator('#capture-project')).toHaveValue('billing');
});

test('work waiting for a Claude slot has a row at once, says so in New work, and Start now starts it (#944)', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    (
      window.__keltaMock!.state.settings.value as unknown as { claude: { max_live: number } }
    ).claude.max_live = 1;
    window.__keltaMock!.state.settings.sources['claude.max_live'] = 'global';
  });
  const field = page.locator('#home-capture-text');
  await field.fill('Speed up search');
  await page.keyboard.press('Control+Enter');
  const line = page.getByTestId('home-capture-log-line');
  await expect(line).toContainText('Waiting for a Claude slot in');
  const queued = lane(page, 'shop').locator('[data-testid="home-row"]', {
    hasText: 'Waiting for a Claude slot',
  });
  await expect(queued).toHaveCount(1);
  await expect(queued).toContainText('Speed up search');
  await page.getByTestId('home-capture-log-start').click();
  await expect(line).toContainText('Started Claude in');
  await expect(lane(page, 'shop').getByText('Waiting for a Claude slot')).toHaveCount(0);
  await expect(
    lane(page, 'shop').locator('[data-testid="home-row"]', { hasText: 'Speed up search' }),
  ).toHaveCount(1);
});

test('a waiting row opens a page that says why, with Start now (#944)', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    (
      window.__keltaMock!.state.settings.value as unknown as { claude: { max_live: number } }
    ).claude.max_live = 1;
    window.__keltaMock!.state.settings.sources['claude.max_live'] = 'global';
  });
  await page.locator('#home-capture-text').fill('Index the docs');
  await page.keyboard.press('Control+Enter');
  const queued = lane(page, 'shop').locator('[data-testid="home-row"]', {
    hasText: 'Waiting for a Claude slot',
  });
  await queued.click();
  await expect(page.getByTestId('waiting-why')).toContainText('Claude sessions are running');
  await page.getByTestId('waiting-start').click();
  await expect(page.getByTestId('waiting-centre')).toHaveCount(0);
});

test('finishing a waiting item from its page leaves the page (#944)', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    (
      window.__keltaMock!.state.settings.value as unknown as { claude: { max_live: number } }
    ).claude.max_live = 1;
    window.__keltaMock!.state.settings.sources['claude.max_live'] = 'global';
  });
  await page.locator('#home-capture-text').fill('Index the docs');
  await page.keyboard.press('Control+Enter');
  await lane(page, 'shop')
    .locator('[data-testid="home-row"]', { hasText: 'Waiting for a Claude slot' })
    .click();
  await page.getByTestId('waiting-cancel').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Finish', exact: true }).click();
  await expect(page.getByTestId('waiting-centre')).toHaveCount(0);
});

const LAUNCHER = 'launcher-958';
const LAUNCHER_UUID = '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a0958';
const LONG = 'Reconcile the payment retry pipeline so that ledger writes stay idempotent across restarts';

async function launch(page: Page, long = false): Promise<void> {
  await page.evaluate(
    ([id, uuid, long]) => {
      const mock = window.__keltaMock!;
      const src = mock.state.sessions.find((x) => x.id.endsWith('0001'))!;
      const s = {
        ...structuredClone(src),
        id,
        title: 'Launcher session',
        name: id,
        work_item_id: null,
        status: 'working' as const,
        hosts_run: false,
        claude: { ...structuredClone(src.claude!), session_uuid: uuid },
      };
      mock.state.sessions.push(s);
      mock.emit({ type: 'session.updated', session: s });
      const base = mock.state.workflowRuns.find((r) => r.run_id === 'wf_f6a7b8c9')!;
      for (const [run_id, status, outcome] of [
        ['wf_n1', null, undefined],
        ['wf_n2', 'failed', 'failed'],
      ] as const) {
        const run = {
          ...structuredClone(base),
          run_id,
          session_uuid: uuid,
          ticket_key: null,
          title: run_id === 'wf_n1' ? (long ? long : 'Nested working run') : 'Nested failed run',
          workflow: long && run_id === 'wf_n2' ? `${long.slice(0, 70).replaceAll(' ', '-')}` : base.workflow,
          status,
          outcome,
          started_at_ms: Date.now() - 60_000,
          last_activity_ms: Date.now(),
        };
        mock.state.workflowRuns.push(run as never);
        mock.emit({ type: 'workflow.updated', run } as never);
      }
    },
    [LAUNCHER, LAUNCHER_UUID, long ? LONG : ''] as const,
  );
  await expect(row(page, 'wf_n2')).toBeVisible();
}

test('runs a session launched sit muted right under it, in no group, and open that session (#958)', async ({
  page,
}) => {
  await open(page);
  await launch(page);
  const ids = await laneIds(page, 'shop');
  const at = ids.indexOf(LAUNCHER);
  expect(ids.slice(at, at + 3)).toEqual([LAUNCHER, 'wf_n2', 'wf_n1']);
  for (const id of ['wf_n1', 'wf_n2']) {
    await expect(row(page, id)).toHaveAttribute('data-nested', 'true');
    await expect(row(page, id).locator('xpath=ancestor::*[@data-testid="home-group"]')).toHaveCount(0);
    await expect(row(page, id)).toHaveAccessibleName(
      /^Nested (working|failed) run.*launched by Launcher session$/,
    );
  }
  await expect(row(page, LAUNCHER)).not.toHaveAttribute('data-nested', /.*/);
  await expect(row(page, 'wf_n1').locator('.label')).toContainText('kelta-ticket-pass');
  expect(
    await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
  ).toEqual([52]);
  const indent = (id: string) =>
    row(page, id)
      .locator('.title')
      .evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft));
  expect(await indent('wf_n1')).toBeGreaterThan(await indent(LAUNCHER));
  const trunk = (id: string) => row(page, id).locator('path').first();
  await expect(trunk(LAUNCHER)).toHaveAttribute('d', 'M8 0V52');
  await expect(trunk('wf_n2')).toHaveAttribute('d', 'M8 0V52M8 0L20 12V52');
  await expect(trunk('wf_n1')).toHaveAttribute('d', 'M8 0V52M20 0V29l2 2');
  const dim = (id: string) =>
    row(page, id).evaluate((e) => [
      getComputedStyle(e.querySelector('.lead')!).opacity,
      getComputedStyle(e.querySelector('[data-testid="line-track"]')!).opacity,
    ]);
  expect(await dim('wf_n1')).toEqual(['0.55', '0.55']);
  expect(await dim('wf_n2')).toEqual(['1', '1']);
  expect(await clippedText(page, 'home-listbox')).toEqual([]);

  await row(page, 'wf_n1').click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', LAUNCHER);
  const columnIndent = (id: string) =>
    page
      .locator(`[data-testid="sidebar-session"][data-id="${id}"]`)
      .evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft));
  expect(await columnIndent('wf_n1')).toBeGreaterThan(await columnIndent(LAUNCHER));
  await page.keyboard.press('Escape');
  await expect(row(page, LAUNCHER)).toHaveAttribute('aria-selected', 'true');

  await selectRow(page, row(page, 'wf_n2'));
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', LAUNCHER);
  await page.keyboard.press('Escape');
  await selectRow(page, row(page, 'wf_n2'));
  await page.keyboard.press('t');
  await expect(page.locator(`[data-testid="terminal-pane"][data-session-id="${LAUNCHER}"]`)).toBeVisible();
  expect(await callsOf(page, 'outside_jump')).toHaveLength(0);
  await expect(page.getByTestId('toasts')).not.toContainText('Could not reach');
});

test('the failed filter keeps the launcher above a matching nested run and drops its siblings (#958)', async ({
  page,
}) => {
  await open(page);
  await launch(page);
  await page.getByTestId('home-headline').locator('[data-bucket="failed"]').click();
  const ids = await laneIds(page, 'shop');
  expect(ids.slice(ids.indexOf(LAUNCHER), ids.indexOf(LAUNCHER) + 2)).toEqual([LAUNCHER, 'wf_n2']);
  expect(ids).not.toContain('wf_n1');
  await page.keyboard.press('Escape');
  await expect(row(page, 'wf_n1')).toBeVisible();
});

test('Open in the decision panel on a failed nested run opens the run itself (#958)', async ({ page }) => {
  await open(page);
  await launch(page);
  const panel = page.getByTestId('decision-panel');
  for (let i = 0; i < 12 && (await panel.getAttribute('data-id')) !== 'wf_n2'; i++)
    await panel.getByTestId('decision-next').click();
  await expect(panel).toHaveAttribute('data-id', 'wf_n2');
  await expect(page.getByTestId('home-headline')).toContainText('failed');
  await page.waitForTimeout(400);
  await panel.getByTestId('decision-option').filter({ hasText: 'Open' }).click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', 'wf_n2');
});

test('J and K visit a launcher, then its nested runs, in screen order (#958)', async ({ page }) => {
  await open(page);
  await launch(page);
  const all = await laneRowIds(page);
  const at = all.indexOf(LAUNCHER);
  expect(all.slice(at, at + 3)).toEqual([LAUNCHER, 'wf_n2', 'wf_n1']);
  await selectRow(page, row(page, LAUNCHER));
  for (const id of all.slice(at + 1, at + 4)) {
    await page.keyboard.press('j');
    await expect(row(page, id)).toHaveAttribute('aria-selected', 'true');
  }
  for (const id of [all[at + 2]!, all[at + 1]!, LAUNCHER]) {
    await page.keyboard.press('k');
    await expect(row(page, id)).toHaveAttribute('aria-selected', 'true');
  }
});

test('Find work on a nested run opens the run itself (#958)', async ({ page }) => {
  await open(page);
  await launch(page);
  await page.keyboard.press('Control+Shift+K');
  await page.getByTestId('palette-input').fill('Nested working run');
  await page.getByTestId('palette-item').filter({ hasText: 'Nested working run' }).first().click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', 'wf_n1');
});

test('a finished run is not nested in "N done today" and opens its own page (#958)', async ({ page }) => {
  await open(page);
  await launch(page);
  await page.evaluate((uuid) => {
    const mock = window.__keltaMock!;
    const base = mock.state.workflowRuns.find((r) => r.run_id === 'wf_f6a7b8c9')!;
    const run = {
      ...structuredClone(base),
      run_id: 'wf_n3',
      session_uuid: uuid,
      ticket_key: null,
      title: 'Nested finished run',
      status: 'completed',
      outcome: 'completed',
      started_at_ms: Date.now() - 120_000,
      ended_at_ms: Date.now() - 60_000,
      last_activity_ms: Date.now() - 60_000,
    };
    mock.state.workflowRuns.push(run as never);
    mock.emit({ type: 'workflow.updated', run } as never);
  }, LAUNCHER_UUID);
  await lane(page, 'shop').getByTestId('home-fold').click();
  await expect(row(page, 'wf_n3')).toBeVisible();
  await expect(row(page, 'wf_n3')).not.toHaveAttribute('data-nested', /.*/);
  await row(page, 'wf_n3').click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', 'wf_n3');
});

for (const [name, size, height] of [
  ['compact', { width: 900, height: 600 }, 44],
  ['680px wide', { width: 680, height: 900 }, 44],
] as const) {
  test(`a long title and a long workflow name on nested rows ellipsize with nothing cut, ${name} (#958)`, async ({
    page,
  }) => {
    await page.setViewportSize(size);
    await open(page);
    await launch(page, true);
    expect(
      await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
    ).toEqual([height]);
    await expect(row(page, 'wf_n1')).toHaveAttribute('data-nested', 'true');
    await expect(row(page, 'wf_n2')).toHaveAttribute('data-nested', 'true');
    expect(
      await row(page, 'wf_n1')
        .locator('.title')
        .evaluate((e) => e.scrollWidth > e.clientWidth),
    ).toBe(true);
    expect(await clippedText(page, 'home-listbox')).toEqual([]);
  });
}

test('a held nested run stays under an outside launcher that ends until the hold is released (#958)', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const o = {
      id: 'out-958',
      cwd: '/Users/ada/code/shop-web',
      title: 'Outside launcher',
      status: 'working' as const,
      pid: 43,
      branch: null,
      ticket: null,
      preview: null,
      updated_at: new Date().toISOString(),
    };
    mock.state.outside = [...mock.state.outside, o];
    mock.emit({ type: 'outside.updated', session: o });
    const base = mock.state.workflowRuns.find((r) => r.run_id === 'wf_f6a7b8c9')!;
    const run = {
      ...structuredClone(base),
      run_id: 'wf_o1',
      session_uuid: o.id,
      ticket_key: null,
      title: 'Outside child run',
      status: null,
      outcome: undefined,
      started_at_ms: Date.now() - 60_000,
      last_activity_ms: Date.now(),
    };
    mock.state.workflowRuns.push(run as never);
    mock.emit({ type: 'workflow.updated', run } as never);
  });
  await expect(row(page, 'wf_o1')).toHaveAttribute('data-nested', 'true');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await row(page, 'wf_o1').hover();
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    mock.state.outside = mock.state.outside.filter((x) => x.id !== 'out-958');
    mock.emit({ type: 'outside.removed', id: 'out-958' });
  });
  await page.waitForTimeout(300);
  const ids = await laneIds(page, 'shop');
  expect(ids.slice(ids.indexOf('out-958'), ids.indexOf('out-958') + 2)).toEqual(['out-958', 'wf_o1']);
  await expect(row(page, 'wf_o1')).toHaveAttribute('data-nested', 'true');
  await page.getByTestId('header-home').hover();
  await expect(row(page, 'out-958')).toHaveCount(0);
  await expect(row(page, 'wf_o1')).not.toHaveAttribute('data-nested', /.*/);
});

test('? lists every key of Home, ⌘. T ⌘J included, but is typed in the New work field (#876)', async ({
  page,
}) => {
  await open(page);
  const field = page.getByTestId('home-new-work-panel').getByRole('textbox').first();
  await field.fill('');
  await field.press('?');
  await expect(field).toHaveValue('?');
  await field.fill('');
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await page.keyboard.press('?');
  const dialog = page.getByRole('dialog', { name: 'All keys' });
  const keyOf = (label: string) => dialog.locator(`dt:has(+ dd:text-is("${label}"))`);
  await expect(keyOf('Stop session')).toContainText('.');
  await expect(keyOf('Open terminal')).toContainText('T');
  await expect(keyOf('Next waiting')).toContainText('J');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(page.getByTestId('home-listbox')).toBeFocused();
});

test('at 1000x700 the key panel of Home scrolls from the keyboard (#876)', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await open(page);
  await selectRow(page, row(page, SESSIONS.shopClaude));
  await page.keyboard.press('?');
  const last = page.getByRole('dialog', { name: 'All keys' }).getByText('Next waiting', { exact: true });
  await expect(last).not.toBeInViewport();
  await page.keyboard.press('End');
  await expect(last).toBeInViewport();
});
