// The work session page (#657): ↩ on a Home lane opens it, Esc returns, T opens the terminal.
import { expect, test, type Page } from '@playwright/test';

import {
  activeProject,
  attemptStatus,
  boot,
  callsOf,
  dispatch,
  hostClaude,
  SESSIONS,
  threeAttempts,
} from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const DROP = 'Control+Shift+Backspace';

const rowOf = (p: Page, id: string) => p.locator(`[data-testid="home-row"][data-id="${id}"]`);

const writes = (page: Page, id: string) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === id)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

async function openPage(page: Page, id: string): Promise<void> {
  if (id === SESSIONS.shopClaude) await hostClaude(page);
  await dispatch(page, 'overview.open');
  await rowOf(page, id).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
}

const emitClaude = (page: Page, steps: { activity?: string; done?: string[] }[]) =>
  page.evaluate(
    ({ id, steps }) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      for (const st of steps) {
        if (st.activity) s.claude!.activity = st.activity;
        for (const d of st.done ?? []) s.claude!.tasks.find((k) => k.id === d)!.state = 'completed';
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      }
    },
    { id: SESSIONS.shopClaude, steps },
  );

test('↩ on a lane opens its page; Esc returns to Home with that row focused', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  await expect(page.getByTestId('home-row').first()).toBeVisible();
  const ids = await page
    .getByTestId('home-row')
    .evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
  const id = SESSIONS.shopClaude;
  expect(ids[0]).not.toBe(id);
  await openPage(page, id);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
  await expect(page.locator('[data-testid="strip-map"] li[aria-current="step"]')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await expect(page.getByTestId('home-listbox')).toHaveAttribute('aria-activedescendant', `home-row-${id}`);
  await expect(rowOf(page, id)).toHaveAttribute('aria-selected', 'true');
});

test('the page header and strip of the shop Claude session', async ({ page }) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('view-header-title')).toContainText(
    'Home › SHOP-142 Rate-limit login attempts',
  );
  await expect(page.getByTestId('session-status')).toContainText('Working');
  await expect(page.locator('[data-testid="strip-map"] li')).toHaveCount(7);
  await expect(page.locator('[data-testid="strip-map"] li[aria-current="step"]')).toHaveText(/Spec/);
});

test('a plain session page has no strip map: the header goes straight to the columns', async ({ page }) => {
  await boot(page);
  await dispatch(page, 'overview.open');
  const plain = page
    .locator('[data-testid="home-lane"] > [data-testid="home-row"]:not([data-terminal])')
    .first();
  const id = (await plain.getAttribute('data-id'))!;
  await openPage(page, id);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
  await expect(page.getByTestId('strip-map')).toHaveCount(0);
});

test('after ⌘. the page keeps its Home row: status, the run phases, and Esc selects that row (#722)', async ({
  page,
}) => {
  const RUN = 'wf_a1b2c3d4';
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await expect(page.locator('[data-testid="strip-map"] li')).toHaveCount(7);
  await page.keyboard.press('Control+Shift+Period');
  await expect.poll(async () => (await callsOf(page, 'session_stop')).length).toBe(1);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', RUN);
  await expect(page.getByTestId('session-status')).toHaveText('Working, Editing src/rate_limit.rs');
  await expect(page.locator('[data-testid="strip-map"] li')).toHaveCount(7);
  await expect(page.locator('[data-testid="strip-map"] li[aria-current="step"]')).toHaveText(/Spec/);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toHaveAttribute('aria-activedescendant', `home-row-${RUN}`);
  await expect(rowOf(page, RUN)).toHaveAttribute('aria-selected', 'true');
  await expect(rowOf(page, RUN)).toHaveAttribute('data-state', 'working');
  await expect(rowOf(page, RUN)).toContainText('Editing src/rate_limit.rs');
});

test("T opens the item's terminal", async ({ page }) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.keyboard.press('t');
  await expect.poll(() => activeProject(page)).toBe('shop');
  await expect(page.getByTestId('global-host')).toHaveCount(0);
  await expect(
    page.locator(
      '[data-testid="workspace"][data-project-id="shop"] [data-testid="pane"][data-focused="true"]',
    ),
  ).toHaveCount(1);
});

test('at 1440 a 120-char branch never shortens the title', async ({ page }) => {
  await boot(page);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    const w = mock.state.work.find((x) => x.id === s.work_item_id)!;
    w.branch = 'feat/' + 'x'.repeat(115);
    mock.emit({ type: 'work.updated', work: structuredClone(w) });
  }, SESSIONS.shopClaude);
  await openPage(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-branch')).toHaveText(/^feat\/x{115}$/);
  await expect(page.getByTestId('session-title')).toHaveText('SHOP-142 Rate-limit login attempts');
  expect(await page.getByTestId('session-title').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
});

type Heard = { state: string[]; activity: string[] };

test('the page announces a state change once and Claude activity at most once per 10 s', async ({ page }) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const heard = () => page.evaluate(() => (window as unknown as { __heard: Heard }).__heard);
  const emit = (patch: Record<string, unknown>, activity?: string) =>
    page.evaluate(
      ([id, patch, activity]) => {
        const mock = window.__keltaMock!;
        const s = mock.state.sessions.find((x) => x.id === id)!;
        Object.assign(s, patch);
        if (activity) s.claude!.activity = activity as string;
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      },
      [SESSIONS.shopClaude, patch, activity] as const,
    );
  await expect(page.getByTestId('session-activity-heard')).toHaveText('Editing src/rate_limit.rs');
  await expect(page.getByTestId('session-announce')).toHaveText('Working');
  await page.evaluate(() => {
    const log: Heard = { state: [], activity: [] };
    (window as unknown as { __heard: Heard }).__heard = log;
    for (const [id, list] of [
      ['session-announce', log.state],
      ['session-activity-heard', log.activity],
    ] as const) {
      const el = document.querySelector(`[data-testid="${id}"]`)!;
      new MutationObserver(() => list.push(el.textContent ?? '')).observe(el, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    }
  });

  for (let i = 0; i < 20; i++) await emit({}, `Step ${i}`);
  await expect(page.getByTestId('session-activity')).toHaveText('Step 19');
  expect(await heard()).toEqual({ state: [], activity: [] });

  await page.evaluate(() => {
    const now = Date.now;
    Date.now = () => now() + 11_000;
  });
  await emit({}, 'Running tests');
  await expect.poll(async () => (await heard()).activity).toEqual(['Running tests']);

  await page.evaluate(() => {
    window.__keltaMock!.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  });
  await emit({ status: 'done', attention: 'done' });
  await emit({ status: 'done', attention: 'done' });
  await expect.poll(async () => (await heard()).state).toEqual(['Claude answered']);
  expect((await heard()).activity).toEqual(['Running tests']);
});

test('a completed plan task is heard', async ({ page }) => {
  await boot(page);
  const setTask = (state: string) =>
    page.evaluate(
      ([id, state]) => {
        const mock = window.__keltaMock!;
        const s = mock.state.sessions.find((x) => x.id === id)!;
        s.claude!.tasks = [{ id: null, title: 'Write the limiter', state: state as 'completed' }];
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      },
      [SESSIONS.shopClaude, state] as const,
    );
  await setTask('in_progress');
  await openPage(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-task-announce')).toHaveText('');
  await setTask('completed');
  await expect(page.getByTestId('session-task-announce')).toHaveText('Write the limiter: Completed');
});

test('the session title carries the wide display face; the meta line stays at 100% (#855)', async ({
  page,
}) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const title = page.getByTestId('session-title');
  await expect(title).toHaveCSS('font-stretch', '112%');
  await expect(title).toHaveCSS('letter-spacing', '-0.3px');
  await expect(page.locator('[data-testid="session-page"] .meta').first()).toHaveCSS('font-stretch', '100%');
});

test('R steers a working Claude: Esc keeps the draft, ↩ pastes it into its terminal', async ({ page }) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await expect(page.getByTestId('session-activity')).toHaveText('Editing src/rate_limit.rs');
  const reply = page.getByTestId('steer-field');
  await expect(reply).toHaveAttribute('placeholder', 'Write to Claude while it works');
  await page.keyboard.press('r');
  await expect(reply).toBeFocused();
  await page.keyboard.type('Keep the default');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('r');
  await expect(reply).toHaveValue('Keep the default');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => writes(page, SESSIONS.shopClaude))
    .toEqual(['\x1b[200~Keep the default\x1b[201~', '\r']);
});

test('after R on a working page, Esc leaves the field, R finds the draft, Esc Esc goes Home with the row selected', async ({
  page,
}) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.keyboard.press('r');
  await page.keyboard.type('Keep the default');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('r');
  await expect(page.getByTestId('steer-field')).toHaveValue('Keep the default');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await expect(rowOf(page, SESSIONS.shopClaude)).toHaveAttribute('aria-selected', 'true');
});

test('⌘⌫ on a working page asks inline, a second ⌘⌫ drops it, goes Home and offers Undo', async ({
  page,
}) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('session-page').getByTestId('inline-confirm')).toContainText(
    'again, Esc to keep',
  );
  await expect(page.getByTestId('key-footer')).toContainText('Drop');
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('session-page')).toHaveCount(0);
  await expect(rowOf(page, SESSIONS.shopClaude)).toHaveCount(0);
  const toasts = page.getByTestId('toasts');
  await expect(toasts).toContainText(/Dropped /);
  await expect(toasts.getByRole('button', { name: /Undo/ })).toBeVisible();
});

test('a Your turn session opens with the reply box focused under its last message', async ({ page }) => {
  await boot(page);
  await hostClaude(page);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'done', attention: 'done' });
    s.claude!.preview = 'Done: token bucket and 429. Should I update the API docs too?';
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  }, SESSIONS.shopClaude);
  await dispatch(page, 'overview.open');
  await rowOf(page, SESSIONS.shopClaude).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('claude-reply')).toBeFocused();
  await expect(page.getByTestId('claude-reply')).toHaveAttribute('placeholder', 'Reply to Claude');
  await expect(page.getByTestId('session-said')).toContainText('Should I update the API docs too?');
  await expect(page.getByTestId('session-activity')).toHaveCount(0);
});

test.describe('at 900x600', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('R from the Log tab selects the Session tab and focuses the steer field', async ({ page }) => {
    await boot(page);
    await openPage(page, SESSIONS.shopClaude);
    await page.getByRole('tab', { name: 'Log', exact: true }).click();
    await page.keyboard.press('r');
    await expect(page.getByRole('tab', { name: 'Session', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('steer-field')).toBeFocused();
  });

  test('no breadcrumb line: the page header sits under the app header and Esc returns Home on the row', async ({
    page,
  }) => {
    const id = SESSIONS.shopClaude;
    await boot(page);
    await openPage(page, id);
    await expect(page.getByTestId('view-header')).toBeHidden();
    expect((await page.getByTestId('session-header').boundingBox())!.y).toBeLessThanOrEqual(40);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-listbox')).toBeFocused();
    await expect(page.getByTestId('home-listbox')).toHaveAttribute('aria-activedescendant', `home-row-${id}`);
    await expect(rowOf(page, id)).toHaveAttribute('aria-selected', 'true');
  });
});

test('an attempt that needs you opens its own page, and its meta says which attempt (#852)', async ({
  page,
}) => {
  await boot(page, 'macos');
  await threeAttempts(page);
  await attemptStatus(page, { 2: 'needs_input', 3: 'working' });
  const row = page.getByTestId('home-row').filter({ hasText: 'Speed up search' });
  await expect(row).toContainText('Needs you');
  await row.locator('.title').click();
  await expect(page.getByTestId('session-page')).toBeVisible();
  await expect(page.getByTestId('compare')).toHaveCount(0);
  await expect(page.getByTestId('session-attempt')).toHaveText('Attempt 2 of 3');
  await expect(page.getByTestId('session-branch')).toBeVisible();
});

test('a stalled attempt that prints output again keeps its own page and the half-typed message (#852)', async ({
  page,
}) => {
  await boot(page, 'macos');
  await threeAttempts(page);
  await attemptStatus(page, { 2: 'working', 3: 'working' });
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions) {
      if (mock.state.work.find((w) => w.id === s.work_item_id)?.attempt?.n !== 2) continue;
      s.last_output_ms = Date.now() - 11 * 60_000;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
  });
  const row = page.getByTestId('home-row').filter({ hasText: 'Speed up search' });
  await expect(row).toContainText('Stalled');
  await row.locator('.title').click();
  await expect(page.getByTestId('session-attempt')).toHaveText('Attempt 2 of 3');
  const reply = page.getByTestId('steer-field');
  await reply.fill('half typed');
  await attemptStatus(page, { 2: 'working' });
  await expect(page.getByTestId('session-attempt')).toHaveText('Attempt 2 of 3');
  await expect(page.getByTestId('compare')).toHaveCount(0);
  await expect(reply).toHaveValue('half typed');
});

test("a working page shows the activity's age and its last ten steps, newest first", async ({ page }) => {
  await page.clock.install();
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const line = page.getByTestId('session-activity-line');
  await expect(line).toHaveText(/^Editing src\/rate_limit\.rs, \d+ s ago$/);
  await page.clock.fastForward(20_000);
  await expect(line).toHaveText(/, [2-5]\d s ago$/);
  await emitClaude(
    page,
    ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'].map((a) => ({ activity: `Reading src/${a}.rs` })),
  );
  await expect(page.getByTestId('session-activity')).toHaveText('Reading src/a6.rs');
  await expect(page.getByRole('list', { name: 'Activity, newest first' })).toBeVisible();
  const items = page.getByTestId('session-recent').locator('li .what');
  await expect(items).toHaveText([
    'Reading src/a5.rs',
    'Reading src/a4.rs',
    'Reading src/a3.rs',
    'Reading src/a2.rs',
    'Reading src/a1.rs',
    'Editing src/rate_limit.rs',
  ]);
  await emitClaude(page, [{ done: ['4'] }]);
  await expect(items.first()).toHaveText('Done: Cover the burst case in rate_limit_test.rs');
  await expect(items).toHaveCount(7);
  await page.clock.fastForward('01:30');
  await expect(line).toHaveText(/, \d+ min ago$/);
});

test('after more than two minutes away, the steps that came in carry a "new" mark that clears after 3 s on screen', async ({
  page,
}) => {
  await page.clock.install();
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await page.clock.fastForward('02:30');
  await emitClaude(page, [
    { done: ['4'] },
    { activity: 'Running cargo test' },
    { activity: 'Reading src/lib.rs' },
  ]);
  await openPage(page, SESSIONS.shopClaude);
  const fresh = page.getByTestId('session-recent-new');
  await expect(fresh).toHaveCount(3);
  await expect(fresh.first()).toHaveText('new');
  await expect(page.getByTestId('session-activity-line').getByTestId('session-recent-new')).toHaveCount(1);
  await expect(
    page
      .getByTestId('session-recent')
      .locator('li', { hasText: 'Editing src/rate_limit.rs' })
      .getByTestId('session-recent-new'),
  ).toHaveCount(0);
  await page.clock.fastForward(3000);
  await expect(fresh).toHaveCount(0);
});

test('a single new activity after more than two minutes away carries one "new" mark, on the activity line', async ({
  page,
}) => {
  await page.clock.install();
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await page.clock.fastForward('02:30');
  await emitClaude(page, [{ activity: 'Running cargo test' }]);
  await openPage(page, SESSIONS.shopClaude);
  const fresh = page.getByTestId('session-recent-new');
  await expect(fresh).toHaveCount(1);
  await expect(page.getByTestId('session-activity-line').getByTestId('session-recent-new')).toHaveText('new');
  await page.clock.fastForward(3000);
  await expect(fresh).toHaveCount(0);
});

test('the strip note keeps its since-time visible: first in the note at 1100x700, in the tooltip at 1000x700', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const cur = page.locator('[data-testid="strip-map"] li[aria-current="step"]');
  const note = cur.locator('.note');
  await expect(note).toHaveText(/^Since \d{1,2}:\d{2}/);
  expect(
    await note.evaluate((el) => {
      const m = /^Since \d{1,2}:\d{2}( [AP]M)?/.exec(el.textContent!)!;
      const r = document.createRange();
      r.setStart(el.firstChild!, 0);
      r.setEnd(el.firstChild!, m[0].length);
      return r.getBoundingClientRect().right <= el.getBoundingClientRect().right;
    }),
  ).toBe(true);
  await page.setViewportSize({ width: 1000, height: 700 });
  await cur.hover();
  await expect(cur.locator('.tip')).toBeVisible();
  await expect(cur.locator('.tip')).toContainText(/Since \d{1,2}:\d{2}/);
});

test('while Claude works Ship is not the primary, and P opens the ship sheet (#875)', async ({ page }) => {
  await boot(page);
  await openPage(page, SESSIONS.shopClaude);
  const ship = page.getByTestId('story-pr-ship');
  await expect(ship).toBeVisible();
  await expect(ship).not.toHaveClass(/\bprimary\b/);
  await expect(page.getByTestId('key-footer').getByText('Ship', { exact: true })).toBeVisible();
  await page.keyboard.press('p');
  await expect(page.getByRole('dialog', { name: /^Ship/ })).toBeVisible();
});

test('a session that launches a run stays itself: its page does not switch to the new run (#925)', async ({
  page,
}) => {
  await boot(page);
  const id = SESSIONS.billingClaude;
  await page.evaluate(async (sid) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === sid)!;
    s.hosts_run = false;
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
    mock.state.workflowRuns = mock.state.workflowRuns.filter(
      (r) => r.session_uuid !== s.claude!.session_uuid,
    );
    await window.__kelta!.stores.workflowRuns.load();
  }, id);
  await openPage(page, id);
  await expect(page.getByTestId('run-rail')).toHaveCount(0);
  const title = await page.getByTestId('session-title').textContent();
  await page.evaluate(async (sid) => {
    const mock = window.__keltaMock!;
    const uuid = mock.state.sessions.find((x) => x.id === sid)!.claude!.session_uuid;
    const live = mock.state.workflowRuns[0]!;
    mock.state.workflowRuns.push({
      ...live,
      run_id: 'wf_launched',
      session_uuid: uuid,
      ticket_key: null,
      status: null,
    });
    await window.__kelta!.stores.workflowRuns.load();
  }, id);
  await expect
    .poll(() =>
      page.evaluate(() => window.__kelta!.stores.workflowRuns.list.some((r) => r.run_id === 'wf_launched')),
    )
    .toBe(true);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', id);
  await expect(page.getByTestId('session-title')).toHaveText(title!);
  await expect(page.getByTestId('run-rail')).toHaveCount(0);
});
