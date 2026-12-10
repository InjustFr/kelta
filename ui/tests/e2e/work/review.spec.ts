// Review and ship on the session page (#669): the diff, request changes, approve and cancel the merge.
import { expect, test, type Locator, type Page } from '@playwright/test';

import { boot, callsOf, clippedText, cssColor, dispatch, SESSIONS } from '../shell/helpers';

test.use({ viewport: { width: 1440, height: 900 } });

const A003 = '0199a6b2-0000-7000-8000-00000000a003';
const REVIEW = '0199a6b2-0000-7000-8000-000000000008';

async function openReview(page: Page, diffText?: { path: string; text: string }[]): Promise<void> {
  await boot(page);
  if (diffText) await page.evaluate((d) => (window.__keltaMock!.state.diffText = d), diffText);
  await page.evaluate((id) => {
    const s = window.__keltaMock!.state.sessions.find((x) => x.id === id);
    if (s) Object.assign(s, { status: 'done', attention: 'done' });
  }, REVIEW);
  await openSession(page);
}

async function openSession(page: Page): Promise<void> {
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await expect(page.getByTestId('diff-row').first()).toBeVisible();
  expect(await page.getByTestId('session-centre').evaluate((e) => e.scrollTop)).toBe(0);
}

const dismissToast = (page: Page) =>
  page.evaluate(() => {
    const t = window.__kelta!.stores.toasts;
    t.dismiss(t.undoId!);
  });

test('] and [ move between files', async ({ page }) => {
  await openReview(page);
  await expect(page.getByTestId('diff-file-at')).toHaveText('File 1 of 3');
  await page.keyboard.press(']');
  await expect(page.getByTestId('diff-file-at')).toHaveText('File 2 of 3');
  await expect(page.getByRole('tab', { selected: true })).toContainText('login.rs');
  await page.keyboard.press('[');
  await expect(page.getByTestId('diff-file-at')).toHaveText('File 1 of 3');
});

test('J and K move line by line so C can target any line', async ({ page }) => {
  await openReview(page);
  const focused = page.locator('[data-testid="diff-row"][data-focused]');
  const first = await focused.innerText();
  await page.keyboard.press('j');
  expect(await focused.innerText()).not.toBe(first);
  await page.keyboard.press('k');
  await expect(focused).toHaveText(first);
});

test('C on a line, then ⌘↩, sends the comment to the session', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('c');
  await expect(page.getByTestId('diff-comment-input')).toBeFocused();
  await page.keyboard.type('use the shared limiter');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => callsOf(page, 'work_send')).toHaveLength(1);
  const args = (await callsOf(page, 'work_send'))[0]!.args as { id: string; prompt: string };
  expect(args.id).toBe(A003);
  expect(args.prompt).toContain('@src/auth/rate_limit.rs#L1');
  expect(args.prompt).toContain('use the shared limiter');
});

test('A right after opening arms; U disarms the merge', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('a');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
  expect((await callsOf(page, 'work_arm_merge'))[0]!.args?.id).toBe(A003);
  await expect(page.getByTestId('ship-merge-cancel')).toBeVisible();
  await dismissToast(page);
  await page.keyboard.press('u');
  await expect.poll(() => callsOf(page, 'work_disarm_merge')).toHaveLength(1);
  await expect(page.getByTestId('ship-merge-cancel')).toBeHidden();
});

test('review opens on the diff with one box for Claude; the header button and R open Request changes', async ({
  page,
}) => {
  await openReview(page);
  await expect(page.getByTestId('claude-reply')).toHaveCount(0);
  await expect(page.getByTestId('session-reply')).toHaveAttribute('title', /^Request changes/);
  await page.keyboard.press('r');
  await expect(page.getByTestId('ship-request')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.getByTestId('session-reply').click();
  await expect(page.getByTestId('ship-request')).toBeFocused();
});

test('armed, the page reads Merging alone with one Cancel the merge, the same words in toast and footer; it disarms (#875)', async ({
  page,
}) => {
  await openReview(page);
  await page.keyboard.press('a');
  await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
  await expect(page.getByTestId('toasts').getByRole('button', { name: /^Cancel the merge/ })).toBeVisible();
  await expect(page.getByTestId('key-footer')).toContainText('Cancel the merge');
  await dismissToast(page);
  await expect(page.getByTestId('session-status')).toHaveText(/^Merging (now|when)/);
  await expect(page.getByTestId('session-page').getByRole('button', { name: /cancel|disarm/i })).toHaveCount(
    1,
  );
  await expect(page.getByTestId('ship-approve')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator(`[data-testid="home-row"][data-id="${REVIEW}"] .status`)).toHaveText(
    /^Working, Merging (now|when)/,
  );
  await openSession(page);
  await page.getByTestId('ship-merge-cancel').click();
  await expect.poll(() => callsOf(page, 'work_disarm_merge')).toHaveLength(1);
  expect((await callsOf(page, 'work_disarm_merge'))[0]!.args?.id).toBe(A003);
  await expect(page.getByTestId('ship-approve')).toBeEnabled();
});

test('the undo toast leaves the strip map stations uncovered', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('a');
  const toast = page.locator('[data-testid="toasts"] > div').first();
  await expect(toast).toBeVisible();
  const last = (await page.getByTestId('strip-map').locator('li').last().boundingBox())!;
  const box = (await toast.boundingBox())!;
  expect(box.y).toBeGreaterThanOrEqual(last.y + last.height);
});

for (const [width, height] of [
  [1440, 900],
  [1440, 680],
  [900, 600],
] as const) {
  test(`at ${width}x${height} approving keeps Request changes in place and its toast off the ship panel's buttons`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await openReview(page);
    const request = page.getByTestId('ship-request');
    const before = (await request.boundingBox())!.y;
    await page.keyboard.press('a');
    await expect(page.getByTestId('ship-merge-cancel')).toBeVisible();
    const toast = page.getByTestId('toasts').locator('.k-toast');
    await expect(toast).toHaveCount(1);
    await toast.evaluate((e) => Promise.all(e.getAnimations({ subtree: true }).map((a) => a.finished)));
    expect(Math.round((await request.boundingBox())!.y)).toBe(Math.round(before));
    const covered = await page.evaluate(() => {
      const t = document.querySelector('[data-testid="toasts"] .k-toast')!.getBoundingClientRect();
      return [...document.querySelectorAll<HTMLElement>('[data-testid="session-ship"] button')]
        .map((b) => b.getBoundingClientRect())
        .filter(
          (b) => b.width > 0 && b.left < t.right && t.left < b.right && b.top < t.bottom && t.top < b.bottom,
        ).length;
    });
    expect(covered).toBe(0);
  });
}

test.describe('at 900x600', () => {
  test.use({ viewport: { width: 900, height: 600 } });

  test('the ship panel is a 56px bottom bar and A in it arms the merge', async ({ page }) => {
    await openReview(page);
    const ship = (await page.getByTestId('session-ship').boundingBox())!;
    const pageBox = (await page.getByTestId('session-page').boundingBox())!;
    expect(Math.round(ship.height)).toBe(56);
    expect(Math.abs(ship.width - pageBox.width)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('ship-approve')).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId('ship-request')).toBeInViewport({ ratio: 1 });
    expect(await clippedText(page, 'session-page')).toEqual([]);
    await page.keyboard.press('a');
    await expect.poll(() => callsOf(page, 'work_arm_merge')).toHaveLength(1);
    expect((await callsOf(page, 'work_arm_merge'))[0]!.args?.id).toBe(A003);
  });

  for (const locale of ['en-US', 'fr-FR', 'de-DE']) {
    test.describe(locale, () => {
      test.use({ locale });

      test('with a deploy step the bar keeps a typable Request changes field and its Send button', async ({
        page,
      }) => {
        await boot(page);
        await page.evaluate(() =>
          window.__kelta!.stores.projects.list.forEach((p) => (p.deploy_after_merge = true)),
        );
        await page.evaluate((id) => {
          const s = window.__keltaMock!.state.sessions.find((x) => x.id === id);
          if (s) Object.assign(s, { status: 'done', attention: 'done' });
        }, REVIEW);
        await openSession(page);
        await expect(
          page.getByRole('checkbox', {
            name: /Then deploy to production|Puis déployer en production|Danach in Produktion ausrollen/,
          }),
        ).toBeVisible();
        await page.getByTestId('ship-request').fill('Please rename it');
        const request = (await page.getByTestId('ship-request').boundingBox())!;
        expect(request.width).toBeGreaterThanOrEqual(120);
        await expect(page.getByTestId('ship-send')).toBeInViewport({ ratio: 1 });
        await expect(page.getByTestId('ship-approve')).toBeInViewport({ ratio: 1 });
        expect(await clippedText(page, 'session-page')).toEqual([]);
      });
    });
  }

  test('from the Log tab ] selects the Diff tab and moves to the next file', async ({ page }) => {
    await openReview(page);
    await page.getByRole('tab', { name: 'Log', exact: true }).click();
    await page.keyboard.press(']');
    await expect(page.getByRole('tab', { name: 'Diff', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByTestId('diff-file-at')).toHaveText('File 2 of 3');
  });

  test('the footer leads with the review keys and every shown item lies inside the window', async ({
    page,
  }) => {
    await openReview(page);
    const footer = page.getByTestId('key-footer');
    await expect(footer.getByText('Comment on line')).toBeInViewport({ ratio: 1 });
    await expect(footer.getByText('Approve and merge')).toBeInViewport({ ratio: 1 });
    const outside = await footer.evaluate((f) =>
      [...f.querySelectorAll<HTMLElement>('.item')]
        .filter((i) => i.checkVisibility())
        .filter((i) => {
          const r = i.getBoundingClientRect();
          return r.top < 0 || r.left < 0 || r.bottom > innerHeight || r.right > innerWidth;
        })
        .map((i) => i.textContent),
    );
    expect(outside).toEqual([]);
  });
});

test('sending changes back cancels an armed merge', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('a');
  await expect(page.getByTestId('ship-merge-cancel')).toBeVisible();
  await expect(page.getByTestId('ship-cancels')).toBeVisible();
  await dismissToast(page);
  await page.keyboard.press('r');
  await expect(page.getByTestId('ship-request')).toBeFocused();
  await page.keyboard.type('use the shared limiter');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => callsOf(page, 'work_send')).toHaveLength(1);
  await expect
    .poll(() =>
      page.evaluate((id) => window.__keltaMock!.state.work.find((w) => w.id === id)!.auto_finish, A003),
    )
    .toBe(false);
  await expect(page.getByTestId('ship-merge-cancel')).toBeHidden();
  await page.evaluate((id) => {
    const s = window.__keltaMock!.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, { status: 'done', attention: 'done' });
    window.__keltaMock!.emit({ type: 'session.updated', session: s });
  }, REVIEW);
  const footer = page.getByTestId('key-footer');
  await expect(footer).toContainText('Approve and merge');
  await expect(footer).not.toContainText('Cancel the merge');
});

test('a refused send names its button and Open accounts lands on Settings › Accounts (#796)', async ({
  page,
}) => {
  await openReview(page);
  await page.evaluate(() =>
    window.__keltaMock!.failNext('work_send', { code: 'needs_auth', message: 'GitHub token expired' }),
  );
  await page.keyboard.press('r');
  await page.keyboard.type('please add docs');
  await page.keyboard.press('ControlOrMeta+Enter');
  const toasts = page.getByTestId('toasts');
  await expect(toasts.getByText('Send back to Claude: GitHub token expired')).toBeVisible();
  await toasts.getByRole('button', { name: /Open accounts/ }).click();
  await expect(page.getByTestId('settings-pane').locator('[data-subsection="accounts"]')).toBeVisible();
});

test('a refused approve names the button it came from (#796)', async ({ page }) => {
  await openReview(page);
  await expect(page.getByTestId('ship-approve')).toHaveText('Approve and merge');
  await page.evaluate(() =>
    window.__keltaMock!.failNext('work_arm_merge', {
      code: 'upstream',
      message: 'GitHub: Pull request is in clean status (422)',
    }),
  );
  await page.keyboard.press('a');
  await expect(
    page.getByTestId('toasts').getByText('Approve and merge: GitHub: Pull request is in clean status (422)'),
  ).toBeVisible();
});

test('after ⌘↩ the page keeps focus and Esc goes Home on the row', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('r');
  await page.keyboard.type('rename the limiter');
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => callsOf(page, 'work_send')).toHaveLength(1);
  await expect(page.getByTestId('session-ship')).toBeHidden();
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await expect(page.getByTestId('home-listbox')).toHaveAttribute(
    'aria-activedescendant',
    `home-row-${REVIEW}`,
  );
});

test('the Files menu opens under its button', async ({ page }) => {
  await openReview(
    page,
    Array.from({ length: 7 }, (_, i) => ({ path: `src/f${i}.rs`, text: '@@ -0,0 +1,1 @@\n+x\n' })),
  );
  const button = page.getByTestId('diff-files');
  await button.click();
  const menu = page.getByRole('menu', { name: 'Files' });
  await expect(menu).toBeVisible();
  const b = (await button.boundingBox())!;
  const m = (await menu.boundingBox())!;
  expect(Math.abs(m.x - b.x)).toBeLessThanOrEqual(4);
  expect(Math.abs(m.y - (b.y + b.height))).toBeLessThanOrEqual(8);
});

test('an unsent review survives leaving for Home', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('c');
  await page.keyboard.type('first draft note');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('diff-view')).toContainText('first draft note');
  await page.getByTestId('ship-request').fill('please also add docs');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  await openSession(page);
  await expect(page.getByTestId('diff-view')).toContainText('first draft note');
  await expect(page.getByTestId('ship-request')).toHaveValue('please also add docs');
});

test('Esc closes the line comment; C on another line starts empty', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('c');
  await page.keyboard.type('first draft note');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('diff-comment-input')).toHaveCount(0);
  await expect(page.getByTestId('session-page')).toBeFocused();
  await page.keyboard.press('c');
  await expect(page.getByTestId('diff-comment-input')).toHaveValue('first draft note');
  await page.keyboard.press('Escape');
  await page.keyboard.press('j');
  await page.keyboard.press('c');
  await expect(page.getByTestId('diff-comment-input')).toHaveValue('');
});

test('] never carries a line comment to the next file', async ({ page }) => {
  await openReview(page);
  await page.keyboard.press('c');
  await page.keyboard.type('first draft note');
  await page.keyboard.press('Escape');
  await page.keyboard.press(']');
  await expect(page.getByTestId('diff-file-at')).toHaveText('File 2 of 3');
  await page.keyboard.press('c');
  await expect(page.getByTestId('diff-comment-input')).toHaveValue('');
  await page.keyboard.type('other');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('diff-view')).not.toContainText('first draft note');
});

test('control boundaries wear --rule-control in light and dark: Request changes, Send back, a Settings select and number (#781)', async ({
  page,
}) => {
  await openReview(page);
  const same = async (controls: Locator[]) => {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      const token = await cssColor(page, 'var(--rule-control)');
      expect(token).not.toBe('rgba(0, 0, 0, 0)');
      for (const c of controls)
        expect(await c.evaluate((e) => getComputedStyle(e).borderTopColor), colorScheme).toBe(token);
    }
  };
  await same([page.getByTestId('ship-request'), page.getByTestId('ship-send')]);
  await page.keyboard.press('c');
  await same([page.getByTestId('diff-comment-input')]);
  await page.keyboard.press('Escape');
  await dispatch(page, 'settings.open', { section: 'general' });
  const select = page.locator('[data-testid="field"][data-path="app.language"]').getByRole('combobox');
  await expect(select).toBeVisible();
  await dispatch(page, 'settings.open', { section: 'terminal' });
  const num = page.locator('[data-testid="field"][data-path="terminal.font_size"] input.num');
  await expect(num).toBeVisible();
  await same([num]);
  await dispatch(page, 'settings.open', { section: 'general' });
  await expect(select).toBeVisible();
  await same([select]);
});

test.describe('at 1440x600', () => {
  test.use({ viewport: { width: 1440, height: 600 } });

  test('answering a decision on Home keeps the file, line, scroll, viewed marks and unsent comment (#794)', async ({
    page,
  }) => {
    const lines = (n: number) => Array.from({ length: n }, (_, i) => `+line ${i + 1}`).join('\n');
    await openReview(page, [
      { path: 'src/a.rs', text: `@@ -0,0 +1,3 @@\n${lines(3)}\n` },
      { path: 'src/b.rs', text: `@@ -0,0 +1,80 @@\n${lines(80)}\n` },
      { path: 'src/c.rs', text: `@@ -0,0 +1,3 @@\n${lines(3)}\n` },
    ]);
    const centre = page.getByTestId('session-centre');
    const focused = page.locator('[data-testid="diff-row"][data-focused]');
    await page.keyboard.press('v');
    await expect(page.getByTestId('diff-file-at')).toHaveText('File 2 of 3');
    for (let i = 0; i < 40; i++) await page.keyboard.press('j');
    await expect(focused).toContainText('line 41');
    await page.keyboard.press('c');
    await page.keyboard.type('half a thought');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('session-page')).toBeFocused();
    const top = await centre.evaluate((e) => e.scrollTop);
    expect(top).toBeGreaterThan(0);
    const rowH = (await focused.boundingBox())!.height;
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('home-listbox')).toBeFocused();
    await page.evaluate(
      ([id, keep]) => {
        const mock = window.__keltaMock!;
        for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude' && x.id !== keep)) {
          Object.assign(s, { status: 'working', attention: 'none', exit_code: null });
          if (s.claude) s.claude.question = null;
          if (s.id === id && s.claude) {
            s.status_at_ms = Date.now() - 60_000;
            s.claude.question = { question: 'Which one?', options: ['Alpha', 'Beta'], body_html: null };
          }
          mock.emit({ type: 'session.updated', session: structuredClone(s) });
        }
        mock.state.workflowRuns = [];
        window.__kelta!.stores.workflowRuns.list = [];
      },
      [SESSIONS.shopClaude, REVIEW],
    );
    await expect(page.getByTestId('decision-question')).toHaveText('Which one?');
    await page.waitForTimeout(300);
    await page.keyboard.press('1');
    await expect(page.getByTestId('toasts')).toContainText('Answered: Alpha');
    await dismissToast(page);
    await page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('session-page')).toBeFocused();
    await expect(page.getByTestId('diff-file-at')).toHaveText('File 2 of 3');
    await expect(focused).toContainText('line 41');
    await expect
      .poll(async () => Math.abs((await centre.evaluate((e) => e.scrollTop)) - top))
      .toBeLessThanOrEqual(rowH);
    await expect(page.getByRole('tab', { name: /a\.rs/ }).locator('svg')).toHaveCount(1);
    await page.keyboard.press('c');
    await expect(page.getByTestId('diff-comment-input')).toHaveValue('half a thought');
  });
});

for (const [locale, back, approve] of [
  ['de-DE', 'Zurück', 'Freigeben und mergen'],
  ['fr-FR', 'Retour', 'Approuver et fusionner'],
] as const) {
  test.describe(`${locale} at 1000x700`, () => {
    test.use({ locale, viewport: { width: 1000, height: 700 } });

    test('the review footer keeps Esc and the approve key', async ({ page }) => {
      await openReview(page);
      const footer = page.getByTestId('key-footer');
      await expect(footer.getByText(back, { exact: true })).toBeInViewport({ ratio: 1 });
      await expect(footer.getByText(approve, { exact: true })).toBeInViewport({ ratio: 1 });
    });

    test('the Home time column stays inside the list', async ({ page }) => {
      await boot(page);
      await dispatch(page, 'overview.open');
      const out = await page.getByTestId('home-listbox').evaluate((list) => {
        const edge = Math.min(list.getBoundingClientRect().right, innerWidth);
        return [...list.querySelectorAll('[data-testid="home-row"] .time')]
          .filter((e) => {
            const r = document.createRange();
            r.selectNodeContents(e);
            return r.getBoundingClientRect().right > edge;
          })
          .map((e) => e.textContent);
      });
      expect(out).toEqual([]);
    });
  });
}
