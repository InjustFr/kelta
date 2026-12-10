// The decision panel (#656): one decision at a time on Home, answered by digits, R and the undo toast.
import { expect, test, type Page } from '@playwright/test';

import type { SessionInfo } from '../../../src/lib/gen';
import { boot, callsOf, contrast, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const GUARD = 300;
const DROP = 'Control+Shift+Backspace';
const A003 = '0199a6b2-0000-7000-8000-00000000a003';
const LONG =
  'Run the guest_orders migration against the shared staging database, or create a throwaway database for it now?';
const REVIEW = '0199a6b2-0000-7000-8000-000000000008';

const panel = (p: Page) => p.getByTestId('decision-panel');
const meta = (p: Page) => p.getByTestId('decision-meta');
const question = (p: Page) => p.getByTestId('decision-question');

const writes = (page: Page, id: string) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === id)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

type Patch = Partial<Omit<SessionInfo, 'claude'>> & { ask?: { question: string; options: string[] } };

async function only(page: Page, patch: Record<string, Patch>): Promise<void> {
  await page.evaluate((patch) => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions.filter((x) => x.kind.type !== 'claude')) {
      mock.emit({ type: 'session.removed', id: s.id });
    }
    mock.state.sessions = mock.state.sessions.filter((x) => x.kind.type === 'claude');
    for (const s of mock.state.sessions) {
      Object.assign(s, { status: 'working', attention: 'none', exit_code: null });
      if (s.claude) s.claude.question = null;
      const { ask, ...rest } = patch[s.id] ?? {};
      Object.assign(s, rest);
      if (ask && s.claude) s.claude.question = { ...ask, body_html: null };
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
  }, patch);
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('home-listbox')).toBeFocused();
}

async function setPr(page: Page, patch: Record<string, unknown>): Promise<void> {
  await page.evaluate((patch) => {
    const mock = window.__keltaMock!;
    Object.assign(mock.state.reviews.find((r) => r.review.ref.number === 13)!.review, patch);
    mock.emit({ type: 'reviews.changed', scope: { kind: 'all' }, new_keys: [] });
  }, patch);
}

/** A click in the trunk gutter selects a row; one on its title opens it, and the 332px column moved the row centre onto the title. */
const GUTTER = { position: { x: 8, y: 14 } };

const rowOf = (page: Page) => page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`);

async function twoQuestions(page: Page): Promise<void> {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: {
      status_at_ms: Date.now() - 120_000,
      ask: { question: 'First?', options: ['Alpha', 'Beta'] },
    },
    [REVIEW]: {
      status_at_ms: Date.now() - 60_000,
      ask: { question: 'Second?', options: ['Gamma', 'Delta'] },
    },
  });
}

async function many(page: Page, n: number, tall = false, mixed = false): Promise<void> {
  await boot(page);
  await page.evaluate((n) => {
    const mock = window.__keltaMock!;
    const src = mock.state.sessions.find((x) => x.id.endsWith('0001'))!;
    const open = mock.state.projects.filter((p) => p.open && !p.builtin).map((p) => p.id);
    for (let i = 0; i < n; i++)
      mock.state.sessions.push({
        ...structuredClone(src),
        id: `d-${i}`,
        title: `Decision ${i}`,
        name: `Decision ${i}`,
        work_item_id: null,
        project_id: open[i % open.length]!,
      });
  }, n);
  await only(
    page,
    Object.fromEntries(
      Array.from({ length: n }, (_, i) => [
        `d-${i}`,
        {
          status_at_ms: Date.now() - (n - i) * 60_000,
          ...(mixed && i % 3 === 1 ? { status: 'waiting_user' } : {}),
          ...(mixed && i % 3 === 2 ? { status: 'error', lifecycle: 'live' } : {}),
          ask:
            mixed && i % 3
              ? undefined
              : tall && i % 2
                ? {
                    question: `Question ${i}? ${'A long question that wraps over several lines. '.repeat(4)}`,
                    options: Array.from(
                      { length: 9 },
                      (_, o) => `Option ${o} ${'with a long label '.repeat(4)}`,
                    ),
                  }
                : { question: `Question ${i}?`, options: ['Alpha', 'Beta'] },
        },
      ]),
    ),
  );
}

const placed = (page: Page) =>
  page.evaluate(() => {
    const p = document.querySelector<HTMLElement>('[data-testid="decision-panel"]')!;
    const r = document
      .querySelector(
        `[data-testid="home-lane"] [data-testid="home-row"][data-id="${CSS.escape(p.dataset.id!)}"]`,
      )!
      .getBoundingClientRect();
    const l = document.querySelector('[data-testid="home-list"]')!.getBoundingClientRect();
    return r.top >= p.getBoundingClientRect().bottom - 1 && r.bottom <= Math.min(l.bottom, innerHeight) + 1;
  });

const covered = (page: Page) =>
  page.evaluate(() => {
    const bottom = document.querySelector('[data-testid="decision-panel"]')!.getBoundingClientRect().bottom;
    return [
      ...document.querySelectorAll<HTMLElement>(
        '[data-testid="home-lane-head"], [data-testid="home-lane"] [data-testid="home-row"]',
      ),
    ]
      .filter((e) => e.getBoundingClientRect().top < bottom - 1)
      .map((e) => e.dataset.id ?? e.dataset.project!);
  });

const BUCKET: Record<string, string> = {
  question: 'needs',
  turn: 'turn',
  keep: 'turn',
  review: 'review',
  failed: 'failed',
};
async function sameN(page: Page): Promise<void> {
  const n = Number(/of (\d+)/.exec((await meta(page).textContent()) ?? '')?.[1]);
  expect(n).toBeGreaterThan(0);
  const bucket = BUCKET[(await panel(page).getAttribute('data-kind'))!];
  await expect(page.locator(`[data-testid="home-headline"] [data-bucket="${bucket}"]`)).toHaveText(
    new RegExp(`^${n} `),
  );
}

const dismissToast = (page: Page) =>
  page.evaluate(() => {
    const t = window.__kelta!.stores.toasts;
    t.dismiss(t.undoId!);
  });

test('two questions: 2 answers the first, then the second shows as 1 of 1', async ({ page }) => {
  await twoQuestions(page);
  await expect(meta(page)).toContainText('1 of 2');
  await expect(question(page)).toHaveText('First?');
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('2');
  await expect(meta(page)).toContainText('1 of 1');
  await expect(question(page)).toHaveText('Second?');
  await expect(panel(page).getByTestId('decision-next')).toHaveCount(0);
  await expect(page.getByTestId('toasts')).toContainText('Answered: Beta');
  await dismissToast(page);
  await expect.poll(() => writes(page, SESSIONS.shopClaude).then((w) => w.join(''))).toContain('Beta');
});

test('the question stays at the regular width (#865)', async ({ page }) => {
  await twoQuestions(page);
  await expect(question(page)).toHaveCSS('font-stretch', '100%');
});

test('the next and previous buttons move between decisions (#798)', async ({ page }) => {
  await twoQuestions(page);
  await expect(meta(page)).toContainText('1 of 2');
  await expect(page.getByTestId('decision-preview')).toHaveCount(0);
  await panel(page).getByTestId('decision-next').click();
  await expect(meta(page)).toContainText('2 of 2');
  await expect(question(page)).toHaveText('Second?');
  await panel(page).getByTestId('decision-prev').click();
  await expect(meta(page)).toContainText('1 of 2');
  await expect(question(page)).toHaveText('First?');
  await panel(page).getByTestId('decision-prev').click();
  await expect(meta(page)).toContainText('2 of 2');
  await expect(panel(page).getByTestId('decision-next')).toHaveAttribute('aria-label', 'Next decision');
});

test('the open decision stays in its lane: each lane counts its needs-you rows, J/K reach the row and a digit answers the panel', async ({
  page,
}) => {
  await boot(page);
  await only(page, { [SESSIONS.shopClaude]: { ask: { question: 'First?', options: ['Alpha', 'Beta'] } } });
  await expect(panel(page)).toHaveAttribute('data-id', SESSIONS.shopClaude);
  for (const l of await page.getByTestId('home-lane').all()) {
    const words = (await l.getByTestId('home-lane-head').locator('.words').textContent()) ?? '';
    await expect(l.locator('[data-testid="home-row"][data-state="needs"]')).toHaveCount(
      Number(/(\d+) needs? you/.exec(words)?.[1] ?? 0),
    );
  }
  const rows = page.getByTestId('home-lane').getByTestId('home-row');
  const ids = await rows.evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
  const at = ids.indexOf(SESSIONS.shopClaude);
  expect(at).toBeGreaterThanOrEqual(0);
  const target = rows.nth(at);
  await expect(target).toHaveAttribute('data-target', 'true');
  await rows.last().click(GUTTER);
  for (let i = at; i < ids.length - 1; i++) await page.keyboard.press('k');
  await expect(target).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('home-listbox')).toHaveAttribute(
    'aria-activedescendant',
    `home-row-${SESSIONS.shopClaude}`,
  );
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('2');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Beta');
});

test('with a 3-option question the footer shows 1–3 Answer and R Write a reply', async ({ page }) => {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: { ask: { question: 'Which?', options: ['Alpha', 'Beta', 'Gamma'] } },
  });
  await expect(panel(page)).toBeVisible();
  const footer = page.getByTestId('key-footer');
  await expect(footer).toContainText('1–3Answer');
  await expect(footer).toContainText('RWrite a reply');
});

test.describe('at 900x600', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('the panel is at most 132px, shows a 110-character question whole and once, and 12 lanes still fit under it', async ({
    page,
  }) => {
    await boot(page);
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
        };
        mock.state.sessions.push(s);
      }
    });
    await only(page, {
      [SESSIONS.shopClaude]: { ask: { question: LONG, options: ['Alpha', 'Beta'] } },
    });
    await page.evaluate(() => {
      const mock = window.__keltaMock!;
      for (const s of mock.state.sessions.filter((x) => x.id.startsWith('c-')))
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
    });
    await expect(panel(page)).toBeVisible();
    expect((await panel(page).boundingBox())!.height).toBeLessThanOrEqual(132);
    expect(await question(page).evaluate((e) => e.scrollHeight - e.clientHeight)).toBe(0);
    expect((await panel(page).textContent())!.split(LONG)).toHaveLength(2);
    const fit = await page.getByTestId('home-list').evaluate((list) => {
      const top = Math.max(
        list.getBoundingClientRect().top,
        document.querySelector('[data-testid="decision-panel"]')!.getBoundingClientRect().bottom,
      );
      const bottom = list.getBoundingClientRect().bottom;
      return [...list.querySelectorAll('[data-testid="home-lane"] [data-testid="home-row"]')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.top >= top && r.bottom <= bottom;
      }).length;
    });
    expect(fit).toBeGreaterThanOrEqual(12);
  });
});

test('the reply field keeps focus when the decision changes under it (#854)', async ({ page }) => {
  await twoQuestions(page);
  await page.keyboard.press('r');
  await expect(page.getByTestId('decision-reply')).toBeFocused();
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    if (s.claude) s.claude.question = null;
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  await expect(question(page)).toHaveText('Second?');
  await expect(page.getByTestId('decision-reply')).toBeFocused();
});

test('U within 10 s shows the question again', async ({ page }) => {
  await twoQuestions(page);
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect(meta(page)).toContainText('1 of 1');
  await page.keyboard.press('u');
  await expect(question(page)).toHaveText('First?');
  await expect(meta(page)).toContainText('1 of 2');
  expect(await writes(page, SESSIONS.shopClaude)).toEqual([]);
});

test('R, typed text and Enter reply to a question decision', async ({ page }) => {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: { ask: { question: 'Which one?', options: ['Alpha', 'Beta'] } },
  });
  await expect(panel(page)).toHaveAttribute('data-kind', 'question');
  await page.keyboard.press('r');
  await expect(page.getByTestId('decision-reply')).toBeFocused();
  await page.keyboard.type('ship it');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('toasts')).toContainText('Answered: ship it');
  await dismissToast(page);
  await expect.poll(() => writes(page, SESSIONS.shopClaude).then((w) => w.join(''))).toContain('ship it');
});

test('an idle plain session is no decision: no panel, no Your turn word, no count', async ({ page }) => {
  await boot(page);
  await only(page, { [SESSIONS.shopClaude]: { status: 'waiting_user' } });
  await expect(panel(page)).toHaveCount(0);
  const row = page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`);
  await expect(row).toBeVisible();
  await expect(row.locator('.word')).toHaveCount(0);
  await expect(page.locator('[data-testid="home-headline"] [data-bucket="turn"]')).toHaveCount(0);
  await expect(page.getByText('Your turn')).toHaveCount(0);
});

test('an asking plain session reads Asks you', async ({ page }) => {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: { ask: { question: 'Which one?', options: ['Alpha', 'Beta'] } },
  });
  const row = page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`);
  await expect(row.locator('.word')).toHaveText('Asks you');
  await expect(page.locator('[data-testid="home-headline"] [data-bucket="needs"]')).toBeVisible();
});

test('an exited plain session is not done today and shows no Finished word', async ({ page }) => {
  await boot(page);
  await only(page, { [SESSIONS.shopClaude]: { lifecycle: 'exited', status: 'exited', exit_code: 0 } });
  await expect(page.locator('[data-testid="home-headline"] [data-bucket="done"]')).toHaveCount(0);
  await expect(page.getByText('Finished')).toHaveCount(0);
  await expect(page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"] .word`)).toHaveCount(
    0,
  );
});

test('1 on review ready arms the merge and shows the cancel toast', async ({ page }) => {
  await boot(page);
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await expect(panel(page)).toHaveAttribute('data-kind', 'review');
  await expect(meta(page)).toContainText('Review ready · 1 of 1');
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
  expect((await callsOf(page, 'work_arm_merge'))[0]!.args?.id).toBe(A003);
  await expect(page.getByTestId('toasts').getByRole('button', { name: /Cancel/ })).toBeVisible();
  await page.keyboard.press('u');
  await expect.poll(() => callsOf(page, 'work_disarm_merge')).toHaveLength(1);
});

test('a review-ready row reads Review ready on its row, in the panel and in the session header', async ({
  page,
}) => {
  await boot(page);
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await expect(meta(page)).toContainText('Review ready · 1 of 1');
  const row = page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`);
  await expect(row.locator('.word')).toHaveText('Review ready');
  await row.click(GUTTER);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-status')).toHaveText(/^Review ready/);
});

test('a review-ready item counts as review ready in the headline and reads the same in the palette', async ({
  page,
}) => {
  await boot(page, 'macos');
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await expect(page.locator('[data-testid="home-headline"] [data-bucket="review"]')).toHaveText(
    /^1 review ready/,
  );
  const row = page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`);
  await expect(row.locator('.word')).toHaveText('Review ready');
  const title = (await row.locator('.title').textContent())!.trim();
  await page.keyboard.press('Meta+K');
  await page.getByTestId('palette-input').fill(title.replace(/^#/, ''));
  const items = page.getByTestId('palette-item').filter({ hasText: title });
  await expect(items.first().locator('.state')).toHaveText('Review ready');
  await expect(items.locator('.state').filter({ hasText: 'Your turn' })).toHaveCount(0);
});

test('the panel of N equals the headline count of its own kind (#817)', async ({ page }) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  await sameN(page);
});

test('Space follows the decision: every step leaves the target row whole in view below the panel (#817)', async ({
  page,
}) => {
  await many(page, 24);
  let scrolled = 0;
  for (let i = 0; i < 24; i++) {
    const was = (await panel(page).getAttribute('data-id'))!;
    await page.keyboard.press('Space');
    await expect(panel(page)).not.toHaveAttribute('data-id', was);
    await expect.poll(() => placed(page)).toBe(true);
    await sameN(page);
    scrolled = Math.max(scrolled, await page.getByTestId('home-list').evaluate((e) => e.scrollTop));
  }
  expect(scrolled).toBeGreaterThan(0);
});

test('Space steps through the decisions in the order Home shows their rows (#840)', async ({ page }) => {
  await many(page, 8, false, true);
  const first = (await panel(page).getAttribute('data-id'))!;
  const visited = [first];
  for (let i = 0; i < 30; i++) {
    const was = (await panel(page).getAttribute('data-id'))!;
    await page.keyboard.press('Space');
    await expect(panel(page)).not.toHaveAttribute('data-id', was);
    const id = (await panel(page).getAttribute('data-id'))!;
    if (id === first) break;
    visited.push(id);
  }
  const shown = await page
    .locator('[data-testid="home-lane"] [data-testid="home-row"]')
    .evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
  expect(visited).toHaveLength(5);
  expect(shown.filter((id) => visited.includes(id))).toEqual(visited);
});

test('a tall panel after short ones never covers the target row (#817)', async ({ page }) => {
  await many(page, 12, true);
  for (let i = 0; i < 12; i++) {
    const was = (await panel(page).getAttribute('data-id'))!;
    await page.keyboard.press('Space');
    await expect(panel(page)).not.toHaveAttribute('data-id', was);
    await expect.poll(() => placed(page)).toBe(true);
  }
});

test('the preview lists the next three decisions and a click on one opens it, scrolled into view (#817)', async ({
  page,
}) => {
  await many(page, 24);
  const items = page.getByTestId('decision-preview-item');
  await expect(items).toHaveCount(3);
  const ids = await items.evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
  await page.keyboard.press('Space');
  await expect(panel(page)).toHaveAttribute('data-id', ids[0]!);
  await page.waitForTimeout(GUARD);
  const id = (await items.nth(2).getAttribute('data-id'))!;
  await items.nth(2).click();
  await expect(panel(page)).toHaveAttribute('data-id', id);
  await expect.poll(() => placed(page)).toBe(true);
});

test('a question on a session with ended runs keeps those runs on Home and the counts consistent (#814)', async ({
  page,
}) => {
  await boot(page);
  await page.getByTestId('header-home').click();
  const ENDED = ['wf_f6a7b8c9', 'wf_r0a7b8c9d', 'wf_r1a7b8c9d', 'wf_r2a7b8c9d', 'wf_r3a7b8c9d'];
  await expect(meta(page)).toBeVisible();
  for (const id of ENDED)
    await expect(page.locator(`[data-testid="home-row"][data-id="${id}"]`)).toHaveCount(1);
  await sameN(page);

  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'needs_input', attention: 'none', status_at_ms: Date.now() });
    if (s.claude) s.claude.question = { question: 'Ship it?', options: ['Yes', 'No'], body_html: null };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);

  await expect(page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`)).toHaveCount(1);
  for (const id of ENDED)
    await expect(page.locator(`[data-testid="home-row"][data-id="${id}"]`)).toHaveCount(1);
  await sameN(page);
});

async function failedRunPanel(page: Page, id: string): Promise<void> {
  await boot(page);
  await page.getByTestId('header-home').click();
  await page.evaluate((sid) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === sid)!;
    Object.assign(s, { status: 'needs_input', attention: 'none', status_at_ms: Date.now() });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  for (let i = 0; i < 12 && (await panel(page).getAttribute('data-id')) !== id; i++)
    await panel(page).getByTestId('decision-next').click();
  await expect(panel(page)).toHaveAttribute('data-id', id);
  await expect(panel(page)).toHaveAttribute('data-kind', 'failed');
}

test('a failed run row that Kelta did not start on a ticket offers only Open and never restarts the session (#814)', async ({
  page,
}) => {
  await failedRunPanel(page, 'wf_r0a7b8c9d');
  await expect(page.getByTestId('decision-option')).toHaveText(['1Open']);
  await page.keyboard.press('1');
  expect(await callsOf(page, 'session_restart')).toHaveLength(0);
  expect(await callsOf(page, 'workflow_run')).toHaveLength(0);
});

test('a failed run row offers the same restart as its page and never restarts the session (#831)', async ({
  page,
}) => {
  await failedRunPanel(page, 'wf_f6a7b8c9');
  await expect(page.getByTestId('decision-option')).toHaveText(['1Restart from Triage', '2Open']);
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect.poll(async () => (await callsOf(page, 'workflow_run')).length).toBe(1);
  expect((await callsOf(page, 'workflow_run'))[0]?.args).toMatchObject({
    ticket: { key: 'SHOP-151' },
    workflow: 'kelta-ticket-pass',
  });
  expect(await callsOf(page, 'session_restart')).toHaveLength(0);
});

test('a digit right after the panel changes is ignored', async ({ page }) => {
  await twoQuestions(page);
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect(meta(page)).toContainText('1 of 1');
  await page.keyboard.press('1');
  await expect(question(page)).toHaveText('Second?');
  await expect(page.getByTestId('toasts')).not.toContainText('Gamma');
  await dismissToast(page);
  expect(await writes(page, REVIEW)).toEqual([]);
});

for (const [width, height] of [
  [1440, 900],
  [900, 600],
] as const)
  test(`one option: the chip edge reads at 3:1 on the panel and no empty band sits under it, dark ${width}x${height} (#783)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: 'dark' });
    await boot(page);
    await page.evaluate((id) => {
      window.__keltaMock!.state.tails[id] = '';
    }, SESSIONS.shopClaude);
    await only(page, { [SESSIONS.shopClaude]: { status: 'needs_input' } });
    const option = page.getByTestId('decision-option');
    await expect(option).toHaveText('1Open');
    const ground = await panel(page).evaluate((e) => getComputedStyle(e).backgroundColor);
    const edge = await option.evaluate((e) => getComputedStyle(e).borderTopColor);
    expect(await contrast(page, edge, ground)).toBeGreaterThanOrEqual(3);
    const { top, band } = await panel(page).evaluate((p) => ({
      top: parseFloat(getComputedStyle(p).paddingTop),
      band:
        p.getBoundingClientRect().bottom -
        p.querySelector('[data-testid="decision-option"]')!.getBoundingClientRect().bottom,
    }));
    expect(band).toBeLessThanOrEqual(top + 0.5);
  });

test('a permission menu reads Allow once, Always allow in the project, Deny and writes the raw key', async ({
  page,
}) => {
  await boot(page);
  await page.evaluate((id) => {
    window.__keltaMock!.state.tails[id] = [
      ' Do you want to proceed?',
      ' ❯ 1. Yes',
      "   2. Yes, and don't ask again for npm commands",
      '   3. No, and tell Claude what to do differently (esc)',
    ].join('\n');
  }, SESSIONS.shopClaude);
  await only(page, { [SESSIONS.shopClaude]: { status: 'needs_input' } });
  const options = page.getByTestId('decision-option');
  await expect(options).toHaveCount(3);
  await expect(options.nth(0)).toHaveText('1Allow once');
  await expect(options.nth(1)).toHaveText(/2\s*Always allow in /);
  await expect(options.nth(2)).toHaveText('3Deny');
  await expect(panel(page)).toContainText('adds it to');
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('2');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Always allow in');
  await dismissToast(page);
  await expect.poll(() => writes(page, SESSIONS.shopClaude)).toEqual(['2']);
});

test('a failed decision offers Retry, Open and a keyboard Drop', async ({ page }) => {
  await boot(page);
  await only(page, { [SESSIONS.shopClaude]: { status: 'error', lifecycle: 'live' } });
  await expect(panel(page)).toHaveAttribute('data-kind', 'failed');
  await expect(page.getByTestId('decision-option')).toHaveText(['1Retry', '2Open']);
  await expect(panel(page).getByRole('button', { name: 'Drop' })).toBeVisible();
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('home-lane').getByTestId('inline-confirm')).toBeVisible();
  await expect(panel(page).getByTestId('inline-confirm')).toBeVisible();
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('toasts')).toContainText('Dropped');
});

test('a click landing on a panel that just appeared does nothing', async ({ page }) => {
  await boot(page);
  await only(page, { [SESSIONS.shopClaude]: { status: 'error', lifecycle: 'live' } });
  await expect(panel(page)).toHaveAttribute('data-kind', 'failed');
  const retry = page.getByTestId('decision-option').first();
  await retry.dispatchEvent('click');
  await panel(page).getByRole('button', { name: 'Drop' }).dispatchEvent('click');
  await expect(page.getByTestId('toasts')).not.toContainText('Dropped');
  await page.waitForTimeout(GUARD);
  await panel(page).getByRole('button', { name: 'Drop' }).click();
  await expect(page.getByTestId('toasts')).toContainText('Dropped');
});

test('Drop reaches a failed decision picked in the list', async ({ page }) => {
  await boot(page);
  await only(page, {});
  await page.keyboard.press('ArrowDown');
  const id = await page.locator('[data-testid="home-list"] [aria-selected="true"]').getAttribute('data-id');
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'error', lifecycle: 'live' });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, id!);
  await expect(panel(page)).toHaveAttribute('data-kind', 'failed');
  await page.getByTestId('home-pane').focus();
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('home-lane').getByTestId('inline-confirm')).toBeVisible();
  await page.keyboard.press(DROP);
  await expect(page.getByTestId('toasts')).toContainText('Dropped');
});

const boxes = (page: Page) =>
  page
    .locator('[data-testid="home-lane"] [data-testid="home-row"]')
    .evaluateAll((l) => l.map((e) => [(e as HTMLElement).dataset.id!, e.getBoundingClientRect().y] as const));

test('answering the only decision while Home is focused, a new decision opens in place and 1 answers it', async ({
  page,
}) => {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: {
      status_at_ms: Date.now() - 120_000,
      ask: { question: 'First?', options: ['Alpha', 'Beta'] },
    },
  });
  await expect(meta(page)).toContainText('1 of 1');
  const asked = await boxes(page);
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect(panel(page)).toHaveCount(0);
  const before = await boxes(page);
  expect(before).toEqual(asked);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status_at_ms: Date.now() });
    if (s.claude) s.claude.question = { question: 'Second?', options: ['Gamma', 'Delta'], body_html: null };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  await expect(question(page)).toHaveText('Second?', { timeout: 500 });
  const after = await boxes(page);
  expect(after).toEqual(before);
  await dismissToast(page);
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Gamma');
});

test('U after answering the only decision while Home is focused brings the panel back', async ({ page }) => {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: {
      status_at_ms: Date.now() - 120_000,
      ask: { question: 'First?', options: ['Alpha', 'Beta'] },
    },
  });
  await expect(meta(page)).toContainText('1 of 1');
  await page.waitForTimeout(GUARD);
  await page.keyboard.press('1');
  await expect(panel(page)).toHaveCount(0);
  await page.keyboard.press('u');
  await expect(question(page)).toHaveText('First?');
  await expect(meta(page)).toContainText('1 of 1');
});

test('a decision arriving while Home is focused and nothing was asked opens the panel once and 1 answers it', async ({
  page,
}) => {
  await boot(page);
  await only(page, {});
  await expect(panel(page)).toHaveCount(0);
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status_at_ms: Date.now() });
    if (s.claude) s.claude.question = { question: 'Arrived?', options: ['Alpha', 'Beta'], body_html: null };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SESSIONS.shopClaude);
  await expect(question(page)).toHaveText('Arrived?', { timeout: 500 });
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await panel(page).evaluate((e) => ((e as HTMLElement & { seen?: boolean }).seen = true));
  await page.waitForTimeout(GUARD);
  await expect(panel(page)).toHaveCount(1);
  expect(await panel(page).evaluate((e) => (e as HTMLElement & { seen?: boolean }).seen)).toBe(true);
  await page.keyboard.press('1');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Alpha');
  await dismissToast(page);
  await expect.poll(() => writes(page, SESSIONS.shopClaude).then((w) => w.join(''))).toContain('Alpha');
});

for (const [width, height] of [
  [1440, 900],
  [1000, 700],
] as const)
  test(`the first decision to arrive while Home is held covers no lane or row and keeps the order and selection, ${width}x${height} (#851)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    await only(page, {});
    await expect(panel(page)).toHaveCount(0);
    await page.keyboard.press('j');
    const rows = page.getByTestId('home-lane').getByTestId('home-row');
    const selected = rows.and(page.locator('[aria-selected="true"]'));
    const ids = () => rows.evaluateAll((l) => l.map((e) => (e as HTMLElement).dataset.id!));
    const picked = (await selected.getAttribute('data-id'))!;
    const order = await ids();
    await page.evaluate((id) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      Object.assign(s, { status_at_ms: Date.now() });
      if (s.claude) s.claude.question = { question: 'Arrived?', options: ['Alpha', 'Beta'], body_html: null };
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }, SESSIONS.shopClaude);
    await expect(question(page)).toHaveText('Arrived?');
    await expect(page.getByTestId('home-listbox')).toBeFocused();
    await expect.poll(() => covered(page)).toEqual([]);
    await expect(selected).toHaveAttribute('data-id', picked);
    expect(await ids()).toEqual(order);
    for (const bucket of ['needs', 'working']) {
      const n = await rows.and(page.locator(`[data-state="${bucket}"]`)).count();
      expect(n).toBeGreaterThan(0);
      await expect(page.locator(`[data-testid="home-headline"] [data-bucket="${bucket}"]`)).toHaveText(
        new RegExp(`^${n} `),
      );
    }
  });

test('CI failed: Checks failed names the check, no Review ready on Home or the page, the primary sends failures (#792)', async ({
  page,
}) => {
  await boot(page);
  await setPr(page, { ci: 'failure', failed_check_names: ['test (ubuntu)'] });
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await expect(rowOf(page).locator('.status')).toContainText('Checks failed');
  await expect(page.getByText('Review ready')).toHaveCount(0);
  await rowOf(page).click(GUTTER);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-status')).toHaveText(/^Checks failed/);
  await expect(page.getByTestId('ship-title')).toHaveText('Checks failed');
  await expect(page.locator('[data-testid="ship-decision"] .say > span:not(.off)')).toHaveText(
    'Failing: test (ubuntu).',
  );
  await expect(page.getByText('Review ready')).toHaveCount(0);
  await expect(page.getByTestId('ship-approve')).toHaveCount(0);
  await page.keyboard.press('a');
  await page.getByTestId('ship-fix').click();
  await expect.poll(() => callsOf(page, 'work_feedback')).toHaveLength(1);
  expect((await callsOf(page, 'work_feedback'))[0]!.args?.id).toBe(A003);
  expect(await callsOf(page, 'work_arm_merge')).toEqual([]);
});

test('conflict: Conflicts with main on Home and the page, the primary rebases (#792)', async ({ page }) => {
  await boot(page);
  await setPr(page, { mergeable: false });
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await expect(rowOf(page).locator('.status')).toContainText('Conflicts with main');
  await rowOf(page).click(GUTTER);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-status')).toHaveText(/^Conflicts with main/);
  await expect(page.getByTestId('ship-title')).toHaveText('Conflicts with main');
  await page.keyboard.press('a');
  await page.getByTestId('ship-rebase').click();
  await expect.poll(() => callsOf(page, 'work_rebase')).toHaveLength(1);
  expect((await callsOf(page, 'work_rebase'))[0]!.args?.op).toMatchObject({ kind: 'start', onto: 'base' });
  expect(await callsOf(page, 'work_arm_merge')).toEqual([]);
});

test('no CI and clean: Review ready on Home, A arms on Home and on the page, the panel merges now (#792)', async ({
  page,
}) => {
  await boot(page);
  await setPr(page, { ci: 'none' });
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await expect(page.locator('[data-testid="home-headline"] [data-bucket="review"]')).toHaveText(
    /^1 review ready/,
  );
  await expect(rowOf(page).locator('.word')).toHaveText('Review ready');
  await rowOf(page).click(GUTTER);
  await page.keyboard.press('a');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
  expect((await callsOf(page, 'work_arm_merge'))[0]!.args?.id).toBe(A003);
  await page.keyboard.press('u');
  await expect.poll(() => callsOf(page, 'work_disarm_merge')).toHaveLength(1);
  await rowOf(page).click(GUTTER);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ship-title')).toHaveText('Review ready');
  await expect(page.getByTestId('ship-approve')).toHaveText('Approve and merge');
  await page.keyboard.press('a');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(2);
});

test('one approve label on the Home panel, both footers and the page; the review page has one primary (#875)', async ({
  page,
}) => {
  await boot(page);
  await setPr(page, { ci: 'none' });
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await rowOf(page).click(GUTTER);
  await expect(panel(page).getByTestId('decision-option').first()).toContainText('Approve and merge');
  await expect(page.getByTestId('key-footer')).toContainText('Approve and merge');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('ship-approve')).toHaveText('Approve and merge');
  await expect(page.getByTestId('key-footer')).toContainText('Approve and merge');
  await expect(page.getByTestId('story-pr-open_pr')).toBeVisible();
  await expect(page.getByTestId('session-page').locator('button.primary')).toHaveCount(1);
});

test('an armed merge keeps its Cancel through a drop and U; then U on the armed row disarms it (#813)', async ({
  page,
}) => {
  await boot(page);
  await setPr(page, { ci: 'none' });
  await only(page, {
    [REVIEW]: { status: 'done', attention: 'done' },
    [SESSIONS.billingClaude]: { exit_code: 1 },
  });
  await rowOf(page).click(GUTTER);
  await page.keyboard.press('a');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
  const failed = page.locator(`[data-testid="home-row"][data-id="${SESSIONS.billingClaude}"]`);
  await failed.click(GUTTER);
  await page.keyboard.press(DROP);
  await page.keyboard.press(DROP);
  await expect(failed).toHaveCount(0);
  const toasts = page.getByTestId('toasts');
  await expect(toasts).toContainText('merges when ready');
  await expect(toasts).toContainText('Dropped ');
  await page.keyboard.press('u');
  await expect(failed).toBeVisible();
  await expect(toasts).not.toContainText('Dropped ');
  await expect(toasts).toContainText('merges when ready');
  await dismissToast(page);
  await expect(toasts).not.toContainText('merges when ready');
  await rowOf(page).click(GUTTER);
  await expect(page.getByTestId('key-footer')).toContainText('Cancel the merge');
  expect(await callsOf(page, 'work_disarm_merge')).toEqual([]);
  await page.keyboard.press('u');
  await expect.poll(() => callsOf(page, 'work_disarm_merge')).toHaveLength(1);
  expect((await callsOf(page, 'work_disarm_merge'))[0]!.args?.id).toBe(A003);
});

test('an armed row whose merge already happened offers no Cancel the merge', async ({ page }) => {
  await boot(page);
  await setPr(page, { ci: 'none' });
  await only(page, { [REVIEW]: { status: 'done', attention: 'done' } });
  await rowOf(page).click(GUTTER);
  await page.keyboard.press('a');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
  await dismissToast(page);
  await expect(page.getByTestId('key-footer')).toContainText('Cancel the merge');
  await page.evaluate((id) => {
    const w = window.__keltaMock!.state.work.find((x) => x.id === id)!;
    w.state = { kind: 'merged', detail: null };
    window.__keltaMock!.emit({ type: 'work.updated', work: structuredClone(w) });
  }, A003);
  await expect(page.getByTestId('key-footer')).not.toContainText('Cancel the merge');
});

const status = (p: Page, id: string) => p.locator(`[data-testid="home-row"][data-id="${id}"] .status`);
const PASTE = (s: string) => `\x1b[200~${s}\x1b[201~`;

async function answerFirst(page: Page): Promise<void> {
  await boot(page);
  await only(page, { [SESSIONS.shopClaude]: { ask: { question: 'First?', options: ['Alpha', 'Beta'] } } });
  await page.waitForTimeout(GUARD);
}

test('leaving within the undo window writes the answer once (#797)', async ({ page }) => {
  await answerFirst(page);
  await page.keyboard.press('1');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Alpha');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  await expect.poll(() => writes(page, SESSIONS.shopClaude)).toEqual([PASTE('Alpha'), '\r']);
  await expect(page.getByTestId('toasts')).not.toContainText('Answered: Alpha');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeunload')));
  await page.evaluate(() => window.__kelta!.stores.toasts.flushUndo());
  await page.waitForTimeout(300);
  expect(await writes(page, SESSIONS.shopClaude)).toEqual([PASTE('Alpha'), '\r']);
});

test('an answered row reads Sending… until the write, then Working (#797)', async ({ page }) => {
  await answerFirst(page);
  await page.keyboard.press('1');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Alpha');
  await expect(status(page, SESSIONS.shopClaude)).toHaveText('Working, Sending…');
  await expect(panel(page)).toHaveCount(0);
  await dismissToast(page);
  await expect.poll(() => writes(page, SESSIONS.shopClaude)).toHaveLength(2);
  await expect(status(page, SESSIONS.shopClaude).locator('.word')).toHaveText('Working');
  await expect(status(page, SESSIONS.shopClaude)).not.toContainText('Sending');
});

test('a failed answer comes back with Retry, which writes it (#797)', async ({ page }) => {
  await answerFirst(page);
  await page.evaluate(() =>
    window.__keltaMock!.failNext('session_write', { code: 'network', message: 'daemon went away' }),
  );
  await page.keyboard.press('1');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Alpha');
  await dismissToast(page);
  const toast = page.getByTestId('toasts');
  await expect(toast).toContainText('Sending to the session failed');
  await expect(question(page)).toHaveText('First?');
  await toast.getByRole('button', { name: /Retry/ }).click();
  await expect.poll(() => writes(page, SESSIONS.shopClaude)).toEqual([PASTE('Alpha'), PASTE('Alpha'), '\r']);
  await expect(panel(page)).toHaveCount(0);
});

test('option buttons are named by their answer and carry their digit as a shortcut (#854)', async ({
  page,
}) => {
  await twoQuestions(page);
  await expect(page.getByTestId('decision-panel').getByRole('group')).toMatchAriaSnapshot(`
    - group "First?":
      - button "Alpha"
      - button "Beta"
  `);
  const options = page.getByTestId('decision-option');
  await expect(options.nth(0)).toHaveAttribute('aria-keyshortcuts', '1');
  await expect(options.nth(1)).toHaveAttribute('aria-keyshortcuts', '2');
  await expect(page.getByRole('button', { name: 'Alpha', exact: true })).toBeVisible();
});

test('activating an option with the keyboard hands focus to the next decision first option (#854)', async ({
  page,
}) => {
  await twoQuestions(page);
  await page.waitForTimeout(GUARD);
  await page.getByTestId('decision-option').first().focus();
  await page.keyboard.press('Enter');
  await expect(question(page)).toHaveText('Second?');
  await expect(page.getByTestId('decision-option').first()).toBeFocused();
  await expect(page.getByTestId('decision-option').first()).toHaveText(/Gamma/);
  await dismissToast(page);
});

test('answering the last decision with the keyboard lands on the home listbox (#854)', async ({ page }) => {
  await boot(page);
  await only(page, {
    [SESSIONS.shopClaude]: { ask: { question: 'Only?', options: ['Alpha', 'Beta'] } },
  });
  await expect(question(page)).toHaveText('Only?');
  await page.waitForTimeout(GUARD);
  await page.getByTestId('decision-option').first().focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await dismissToast(page);
});
