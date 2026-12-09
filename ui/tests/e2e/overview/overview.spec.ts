// Overview (#575, DIRECTION §5.1): every Claude session and workflow run by state, across open projects, with the keys.
import { expect, test, type Page } from '@playwright/test';

import { activeProject, boot, callsOf, dispatch, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const FAILED = '0199a6b2-0000-7000-8000-0000000000f1';
const DONE = '0199a6b2-0000-7000-8000-000000000008';
const NEEDS = SESSIONS.billingClaude;

const pane = (p: Page) => p.getByTestId('overview-pane');
const rowsOf = (p: Page) => p.getByTestId('overview-row');
const row = (p: Page, id: string) => p.locator(`[data-testid="overview-row"][data-id="${id}"]`);
const group = (p: Page, s: string) => p.locator(`[data-testid="overview-group"][data-state="${s}"]`);
const chip = (p: Page) => p.getByTestId('overview-filter-chip');
const detail = (p: Page) => p.getByTestId('overview-detail');

/** Gives NEEDS an MCP `ask` question (not Claude's own prompt) and a task list. */
async function ask(page: Page): Promise<void> {
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    s.status = 'working';
    s.claude!.question = {
      question: 'Which candidate?',
      options: ['Alpha', 'Beta', 'Gamma'],
      body_html: null,
    };
    s.claude!.tasks = [
      { id: '1', title: 'Read the rounding code', state: 'completed' },
      { id: '2', title: 'Fix invoice rounding', state: 'in_progress' },
      { id: '3', title: 'Add a regression test', state: 'pending' },
    ];
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, NEEDS);
}

const writes = (page: Page) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === NEEDS)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

/** Boots, adds a Failed session and an outside-Kelta one (the mock has neither), and opens Overview. */
async function open(page: Page): Promise<void> {
  await boot(page);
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
      // The stalled run and the one that just ended lose their session: Enter takes them to Workflows, and the ended one stays Finished.
      for (const id of ['wf_b2c3d4e5', 'wf_d4e5f6a7'])
        mock.state.workflowRuns.find((r) => r.run_id === id)!.session_uuid =
          '8d0f1c1e-5c43-4a43-9e57-0b7f3c1a00ff';
      mock.state.outside = [o];
      mock.emit({ type: 'outside.updated', session: o });
    },
    [FAILED],
  );
  await page.getByTestId('header-home').click();
  await expect(pane(page)).toBeFocused();
}

test('groups and counts match the mock sessions', async ({ page }) => {
  await open(page);
  expect(
    await page
      .getByTestId('overview-group')
      .evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.state)),
  ).toEqual(['needs', 'turn', 'failed', 'stalled', 'working', 'finished']);
  await expect(group(page, 'working')).toContainText('Working 3');
  await expect(group(page, 'finished')).toHaveText('2 finished');
  await expect(group(page, 'failed')).toContainText('Failed 2');
  const outside = row(page, 'out-1');
  await expect(outside.locator('.two')).toHaveText(/outside Kelta$/);
  await expect(outside).toHaveAttribute('data-project', 'shop');
});

test('icons: each row shows its state icon and the 14px bot (session) or workflow (run) icon; captions carry the state word', async ({
  page,
}) => {
  await open(page);
  const words = {
    needs: 'Needs you',
    turn: 'Your turn',
    failed: 'Failed',
    stalled: 'Stalled',
    working: 'Working',
    finished: 'Finished',
  } as const;
  for (const r of await rowsOf(page).all()) {
    const state = (await r.getAttribute('data-state')) as keyof typeof words;
    await expect(r.getByRole('img', { name: words[state] })).toBeVisible();
    const run = (await r.getAttribute('data-id'))!.startsWith('wf_');
    const obj = r.getByRole('img', { name: run ? 'Workflow run' : 'Claude session' });
    expect(await obj.evaluate((e) => [e.clientWidth, e.clientHeight])).toEqual([14, 14]);
  }
  for (const [state, word] of Object.entries(words))
    await expect(group(page, state)).toContainText(word, { ignoreCase: true });
});

test('workflow runs: Working, Finished, Stalled and Failed rows with the workflow icon, Phase › agent and a named mini line', async ({
  page,
}) => {
  await open(page);
  await group(page, 'finished').click(); // Finished is folded
  for (const [id, state] of [
    ['wf_a1b2c3d4', 'working'],
    ['wf_d4e5f6a7', 'finished'],
    ['wf_b2c3d4e5', 'stalled'],
    ['wf_f6a7b8c9', 'failed'],
  ] as const)
    await expect(row(page, id)).toHaveAttribute('data-state', state);
  const r = row(page, 'wf_a1b2c3d4');
  await expect(r.getByRole('img', { name: 'Workflow run' })).toBeVisible();
  await expect(r.getByRole('img', { name: 'Working' })).toBeVisible();
  await expect(r.locator('.two')).toContainText('Spec › spec-shop#142');
  await expect(r.getByRole('img', { name: 'Phase 2 of 7, Spec' })).toBeVisible();
  await expect(r.locator('.title')).toHaveText('SHOP-142Rate-limit login');
  expect(
    await r
      .locator('.mini i')
      .first()
      .evaluate((e) => [e.clientWidth, e.clientHeight]),
  ).toEqual([6, 6]);
  await expect(row(page, 'wf_d4e5f6a7').getByRole('img', { name: 'Phase 3 of 3, Review' })).toBeVisible();
  // A failed run says why (#651).
  await expect(row(page, 'wf_f6a7b8c9').locator('.two')).toContainText('Code: cargo nextest: 2 tests failed');
});

test('mini lines end at the row edge so the lines line up; a run with no declared phases has none', async ({
  page,
}) => {
  await open(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const bare = {
      ...structuredClone(mock.state.workflowRuns[0]!),
      run_id: 'wf_bare0001',
      phases: [],
      phase: 'Other',
      title: 'No declared phases',
    };
    mock.state.workflowRuns.push(bare);
    mock.emit({ type: 'workflow.updated', run: bare as never });
  });
  await expect(row(page, 'wf_bare0001')).toBeVisible();
  await expect(row(page, 'wf_bare0001').locator('.mini')).toHaveCount(0);
  await expect(row(page, 'wf_bare0001').locator('.two')).toContainText('Other');
  const edges = await pane(page)
    .locator('.mini')
    .evaluateAll((l) =>
      l.map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right, dots: e.children.length };
      }),
    );
  expect(edges.length).toBeGreaterThan(2);
  // Every mini line ends at the same x; those with as many stations also start there.
  expect(new Set(edges.map((e) => Math.round(e.right))).size).toBe(1);
  for (const dots of new Set(edges.map((e) => e.dots)))
    expect(new Set(edges.filter((e) => e.dots === dots).map((e) => Math.round(e.left))).size).toBe(1);
});

test('Enter on a run without a session opens Workflows with that run selected', async ({ page }) => {
  await open(page);
  await row(page, 'wf_b2c3d4e5').click();
  await page.keyboard.press('Enter');
  const host = page.getByTestId('global-host');
  await expect(host.getByTestId('workflow-board')).toBeVisible();
  await expect(host.locator('[data-run="wf_b2c3d4e5"]')).toHaveAttribute('aria-current', 'true');
  await expect(host.getByTestId('run-detail')).toBeVisible();
});

test('a session switched to needs_input through the mock moves to Needs you', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id.endsWith('0001'))!;
    Object.assign(s, { status: 'needs_input', attention: 'needs_input' });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  });
  await expect(row(page, SESSIONS.shopClaude)).toHaveAttribute('data-state', 'needs');
  // Its two runs (a1b2, c3d4) share the session: they are its decision, not rows of their own (#651).
  await expect(group(page, 'needs')).toContainText('2');
});

test("Enter opens the selected session's tab", async ({ page }) => {
  await open(page);
  await expect(row(page, NEEDS)).toHaveAttribute('aria-current', 'true');
  await page.keyboard.press('Enter');
  await expect.poll(() => activeProject(page)).toBe('billing');
  await expect(page.getByTestId('global-host')).toHaveCount(0);
  await expect(
    page.locator(
      '[data-testid="workspace"][data-project-id="billing"] [data-testid="pane"][data-focused="true"]',
    ),
  ).toHaveCount(1);
});

test('`/` filters by text; Esc leaves the field, the next Esc clears', async ({ page }) => {
  await open(page);
  await page.keyboard.press('/');
  await expect(page.getByTestId('overview-filter')).toBeFocused();
  await page.keyboard.type('Rate-limit');
  await expect(rowsOf(page)).toHaveCount(2); // the session and its run
  await expect(row(page, SESSIONS.shopClaude)).toBeVisible();
  await expect(chip(page)).toBeVisible();
  await page.keyboard.press('Escape'); // leaves the field, keeps the text
  await expect(page.getByTestId('overview-filter')).toHaveValue('Rate-limit');
  await expect(rowsOf(page)).toHaveCount(2);
  await expect(pane(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(rowsOf(page)).toHaveCount(8);
  await expect(chip(page)).toHaveCount(0);
  await expect(pane(page)).toBeFocused();
});

const DROP = 'Control+Shift+Backspace';

test('⌘⌫ on a row shows the inline confirm, Esc keeps it, a second ⌘⌫ drops it, U brings it back', async ({
  page,
}) => {
  await open(page);
  const shop = row(page, SESSIONS.shopClaude);
  await shop.click();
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

test('Esc in the reply field blurs it and keeps the draft; a second Esc leaves Home', async ({ page }) => {
  await open(page);
  await dispatch(page, 'workflows.open');
  await page.getByTestId('header-home').click();
  await ask(page);
  await row(page, NEEDS).click();
  await page.keyboard.press('r');
  const reply = page.getByTestId('claude-reply');
  await expect(reply).toBeFocused();
  await page.keyboard.type('half a thought');
  await page.keyboard.press('Escape');
  await expect(reply).not.toBeFocused();
  await expect(reply).toHaveValue('half a thought');
  await expect(pane(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('global-host').getByTestId('workflow-board')).toBeVisible();
  await expect(pane(page)).toHaveCount(0);
});

test('Home shows keycaps only in the footer, tooltips and menus', async ({ page }) => {
  await open(page);
  await ask(page);
  await row(page, NEEDS).click();
  await expect(page.getByTestId('key-footer')).toContainText('Move');
  const stray = await page
    .locator('kbd')
    .evaluateAll(
      (ks) =>
        ks.filter((k) => !k.closest('[data-testid="key-footer"], [role="tooltip"], [role="menu"]')).length,
    );
  expect(stray).toBe(0);
});

test('`p` filters by project and the chip clears it', async ({ page }) => {
  await open(page);
  await page.keyboard.press('p');
  await page.getByRole('menuitem', { name: 'Billing' }).click();
  await expect(rowsOf(page)).toHaveCount(1);
  await expect(rowsOf(page).first()).toHaveAttribute('data-project', 'billing');
  await expect(chip(page)).toContainText('Billing');
  await chip(page).getByRole('button', { name: 'Clear filter' }).click();
  await expect(rowsOf(page)).toHaveCount(8);
});

test('worst case: 80-character titles and a 40-character project name ellipsize, 200 sessions scroll without layout shift', async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 800 }); // narrow enough for 80 characters to overflow
  await open(page);
  const list = page.getByTestId('overview-list');
  const w0 = await list.evaluate((e) => e.clientWidth);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const shop = JSON.parse(JSON.stringify(window.__kelta!.stores.projects.byId('shop')));
    shop.name = 'Northwind Logistics Shipping Platform UI';
    mock.emit({ type: 'project.updated', project: shop });
    const out = { ...mock.state.outside[0], preview: 'Reading every file in the monorepo '.repeat(9) };
    mock.state.outside = [out];
    mock.emit({ type: 'outside.updated', session: out });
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
  await expect(group(page, 'working')).toContainText('203');
  expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  expect(
    await rowsOf(page).evaluateAll((l) => [...new Set(l.map((e) => e.getBoundingClientRect().height))]),
  ).toEqual([44]);
  const first = row(page, 'w-0');
  expect(await first.locator('.title').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await first.locator('.project .pname').evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await list.evaluate((e) => e.clientWidth)).toBe(w0);
  const out = row(page, 'out-1'); // a 300-char preview ellipsizes and leaves the row's width alone
  await expect(out.locator('.outside')).toBeVisible();
  expect(await out.evaluate((e) => e.scrollWidth === e.clientWidth)).toBe(true);
  expect(await list.evaluate((e) => e.scrollWidth === e.clientWidth)).toBe(true);
  const header = page.getByTestId('view-header');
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
      document.querySelector('[data-testid="overview-pane"]'),
    ];
    return roots
      .flatMap((r) => [
        ...(r?.querySelectorAll<HTMLElement>('button, input, select, [role="tab"], a[href]') ?? []),
      ])
      .filter((e) => e.offsetParent !== null).length;
  });
  expect(n).toBeLessThanOrEqual(15);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme });
    test(`overview screenshot ${colorScheme}`, async ({ page }) => {
      await open(page);
      await group(page, 'finished').click();
      await expect(page.getByTestId('overview-group')).toHaveCount(6);
      const path = test.info().outputPath(`overview-${colorScheme}.png`);
      await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
      await test.info().attach(`overview-${colorScheme}`, { path, contentType: 'image/png' });
    });
  });
}

test('`2` answers the selected Needs you row from the detail; the row leaves Needs you', async ({ page }) => {
  await open(page);
  await ask(page);
  await expect(row(page, NEEDS)).toHaveAttribute('aria-current', 'true');
  await expect(detail(page)).toHaveAttribute('data-id', NEEDS);
  await expect(detail(page)).toContainText('Which candidate?');
  await page.keyboard.press('2');
  await expect.poll(() => writes(page)).toEqual(['\x1b[200~Beta\x1b[201~', '\r']);
  await expect(row(page, NEEDS)).toHaveAttribute('data-state', 'working');
  await expect(group(page, 'needs')).toHaveCount(0);
});

test('`r` focuses the reply field; text then Enter sends it', async ({ page }) => {
  await open(page);
  await ask(page);
  await page.keyboard.press('r');
  await expect(page.getByTestId('claude-reply')).toBeFocused();
  await page.keyboard.type('use postgres');
  await page.keyboard.press('Enter');
  await expect.poll(() => writes(page)).toEqual(['\x1b[200~use postgres\x1b[201~', '\r']);
  await expect(pane(page)).toBeFocused();
});

test('detail icons: question, tasks, branch and a Send button with an accessible name', async ({ page }) => {
  await open(page);
  await ask(page);
  const d = detail(page);
  for (const icon of ['message-circle-question-mark', 'list-checks', 'git-branch'])
    await expect(d.locator(`use[href="#i-${icon}"]`).first()).toBeAttached();
  await expect(page.getByTestId('overview-detail-branch')).toContainText('fix/4567-invoice-rounding');
  const send = d.getByRole('button', { name: 'Send' });
  await expect(send).toBeVisible();
  await expect(send.locator('use[href="#i-send"]')).toBeAttached();
  await expect(page.getByTestId('overview-tail')).toContainText('claude line 1');
});

// Claude's own permission prompt (needs_input, no MCP question): a digit goes raw, and only when the tail shows it.
for (const [name, tail, sent] of [
  ['a menu option in the tail', 'Do you want to proceed?\n❯ 1. Yes\n  2. No', ['2']],
  ['no menu in the tail', 'Reading the invoice code\nStill working', []],
] as const) {
  test(`\`2\` behind Claude's own prompt: ${name} writes ${JSON.stringify(sent)}`, async ({ page }) => {
    await open(page);
    await page.evaluate(
      ([id, tail]) => {
        const mock = window.__keltaMock!;
        const s = mock.state.sessions.find((x) => x.id === id)!;
        s.status = 'needs_input';
        s.claude!.question = null;
        mock.state.tails[id!] = tail!;
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      },
      [NEEDS, tail],
    );
    await expect(row(page, NEEDS)).toHaveAttribute('data-state', 'needs');
    await expect(detail(page)).toHaveAttribute('data-id', NEEDS);
    await page.keyboard.press('2');
    if (sent.length) await expect.poll(() => writes(page)).toEqual(sent);
    else {
      // The tail is read before any write: wait for that call, then assert nothing was sent.
      await expect.poll(async () => (await callsOf(page, 'session_text_tail')).length).toBeGreaterThan(0);
      expect(await writes(page)).toEqual([]);
    }
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} detail`, () => {
    test.use({ colorScheme });
    test(`overview detail screenshots ${colorScheme}`, async ({ page }) => {
      await open(page);
      await ask(page);
      await expect(detail(page)).toContainText('Which candidate?');
      const shot = async (name: string) => {
        const path = test.info().outputPath(`${name}-${colorScheme}.png`);
        await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
        await test.info().attach(`${name}-${colorScheme}`, { path, contentType: 'image/png' });
      };
      await shot('overview-detail-needs');
      await row(page, DONE).click();
      await expect(detail(page)).toHaveAttribute('data-id', DONE);
      await shot('overview-detail-done');
    });
  });
}
