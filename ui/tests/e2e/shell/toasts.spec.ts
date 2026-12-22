import { expect, test, type Locator, type Page } from '@playwright/test';

import { boot, clippedText, dispatch, selectRow, SESSIONS } from './helpers';

const REVIEW = '0199a6b2-0000-7000-8000-000000000008';
const DROP = 'Control+Shift+Backspace';

async function threeToasts(page: Page): Promise<void> {
  await page.evaluate(() => {
    const t = window.__kelta!.stores.toasts;
    t.push(
      {
        level: 'info',
        text: 'Needs you: SHOP-142',
        action: { label: 'Open', command: 'overview.open', args: null },
      },
      { view: null, timeoutMs: 0 },
    );
    t.undoable('Dropped #138', () => {});
    t.push({ level: 'error', text: 'Merging: base branch moved', action: null }, { timeoutMs: 0 });
  });
  await expect(page.getByTestId('toasts').locator('.k-toast')).toHaveCount(3);
}

test('an error toast is an alert, info and undo toasts are not', async ({ page }) => {
  await boot(page);
  await threeToasts(page);
  const alerts = page.getByTestId('toasts').getByRole('alert');
  await expect(alerts).toHaveCount(1);
  await expect(alerts).toContainText('Merging: base branch moved');
});

function covered(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((sel) => {
    const stack = [...document.querySelectorAll('[data-testid="toasts"] .k-toast')].map((e) =>
      e.getBoundingClientRect(),
    );
    return [...document.querySelectorAll<HTMLElement>(sel)]
      .filter((el) => {
        const b = el.getBoundingClientRect();
        return (
          b.width > 0 &&
          stack.some((t) => b.left < t.right && t.left < b.right && b.top < t.bottom && t.top < b.bottom)
        );
      })
      .map((el) => el.textContent?.trim() || sel);
  }, selector);
}

for (const [width, height] of [
  [1440, 900],
  [1200, 800],
  [1000, 700],
] as const) {
  test(`at ${width}x${height} three toasts on Home cover no decision, headline, lane header, station header or time`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(() => {
      window.__keltaMockInit = (state) => {
        const tpl = state.sessions.find((x) => x.id.endsWith('0001'))!;
        const statuses = ['needs_input', 'waiting_user', 'error', 'working'] as const;
        for (let i = 0; i < 36; i++) {
          const clone = structuredClone(tpl);
          clone.id = `0199a6b2-0000-7000-8000-0000000b${String(i).padStart(4, '0')}`;
          clone.project_id = state.projects[i % state.projects.length]!.id;
          clone.status = statuses[i % statuses.length]!;
          clone.attention = clone.status === 'needs_input' ? 'needs_input' : 'none';
          clone.work_item_id = null;
          clone.claude!.session_uuid = `8d0f1c1e-5c43-4a43-9e57-0b7f3c1b${String(i).padStart(4, '0')}`;
          state.sessions.push(clone);
        }
      };
    });
    await boot(page);
    await dispatch(page, 'overview.open');
    await expect(page.getByTestId('decision-panel')).toBeVisible();
    await expect(page.getByTestId('home-row').nth(30)).toBeAttached();
    await threeToasts(page);
    expect(
      await covered(
        page,
        '[data-testid="decision-panel"], [data-testid="home-headline"], [data-testid="home-stations"], [data-testid="home-lane-head"], [data-testid="home-row"] .time',
      ),
    ).toEqual([]);
  });

  test(`at ${width}x${height} three toasts on a review page cover no header, strip, diff header, tab bar or ship panel button`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    await page.evaluate((id) => {
      const s = window.__keltaMock!.state.sessions.find((x) => x.id === id);
      if (s) Object.assign(s, { status: 'done', attention: 'done' });
    }, REVIEW);
    await dispatch(page, 'overview.open');
    await page.locator(`[data-testid="home-row"][data-id="${REVIEW}"]`).click();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('diff-row').first()).toBeVisible();
    await threeToasts(page);
    expect(
      await covered(
        page,
        '[data-testid="session-header"], [data-testid="strip-map"], [data-testid="diff-view"] > .title, [data-testid="diff-summary"], [data-testid="diff-view"] .files, [data-testid="session-page"] [role="tablist"], [data-testid="session-ship"] button',
      ),
    ).toEqual([]);
  });
}

function cutWords(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('[data-testid="home-row"] .status .word')]
      .filter((word) => {
        const w = word.getBoundingClientRect();
        return w.width === 0 || w.right > word.parentElement!.getBoundingClientRect().right + 0.01;
      })
      .map((word) => word.textContent!),
  );
}

async function expectWholeWords(page: Page): Promise<void> {
  await expect.poll(() => cutWords(page)).toEqual([]);
  expect(await covered(page, '[data-testid="home-row"] .status .word')).toEqual([]);
}

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
  [1000, 700],
  [900, 600],
] as const) {
  test(`at ${width}x${height} Home rows keep their state words while a toast shows (#973)`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    await dispatch(page, 'overview.open');
    const words = page.locator('[data-testid="home-row"] .status .word');
    await expect(words.filter({ hasText: 'Review ready' }).first()).toBeVisible();
    await expectWholeWords(page);
    await threeToasts(page);
    await expectWholeWords(page);
    expect(await clippedText(page, 'home-listbox')).toEqual([]);
  });
}

test('the longest state word, on a queued row, stays whole while a toast shows (#973)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await dispatch(page, 'overview.open');
  await page.evaluate(() => {
    const { settings } = window.__keltaMock!.state;
    (settings.value as unknown as { claude: { max_live: number } }).claude.max_live = 1;
    settings.sources['claude.max_live'] = 'global';
  });
  await page.locator('#home-capture-text').fill('Speed up search');
  await page.keyboard.press('Control+Enter');
  const queued = page.locator('[data-testid="home-row"] .word', { hasText: 'Waiting for a Claude slot' });
  await expect(queued).toHaveCount(1);
  await threeToasts(page);
  await expectWholeWords(page);
});

test('a toast leaves the first-run row in its five columns, with no state word (#973)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    window.__keltaMockInit = (state) => {
      state.projects = state.projects.filter((p) => p.builtin);
      state.sessions = [];
      state.outside = [];
      state.workflowRuns = [];
    };
  });
  await page.goto('/');
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  const sample = page.getByTestId('home-specimen').locator('.sample');
  const tracks = () => sample.evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  await expect(sample).toBeVisible();
  expect(await tracks()).toBe(5);
  await threeToasts(page);
  await expect.poll(tracks).toBe(5);
});

async function selectShopRow(page: Page): Promise<Locator> {
  await boot(page);
  await dispatch(page, 'overview.open');
  const shop = page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`);
  await selectRow(page, shop);
  return shop;
}

function rowBoxes(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="home-row"]')].map((e) => {
      const b = e.getBoundingClientRect();
      return `${b.x},${b.y},${b.width},${b.height}`;
    }),
  );
}

async function expectWholeConfirm(page: Page, row: Locator, ellipsized: string[]): Promise<void> {
  const confirm = row.getByTestId('inline-confirm');
  await expect(confirm).toBeVisible();
  const cut = await confirm.evaluate((el) => {
    const edge = el.closest('[data-testid="home-row"]')!.getBoundingClientRect().right;
    const trunk = el.closest('[data-testid="home-row"]')!.querySelector('[data-testid="line-trunk"] .lead')!;
    return [
      ...[...el.querySelectorAll('span')]
        .filter((c) => c.scrollWidth > c.clientWidth || c.getBoundingClientRect().right > edge)
        .map((c) => c.className.split(' ')[0]!),
      ...(trunk.getBoundingClientRect().right > el.getBoundingClientRect().left
        ? ['struck by the line']
        : []),
    ];
  });
  expect(cut).toEqual(ellipsized);
  await expect(row).toHaveAccessibleName((await confirm.locator('.q').textContent())!);
  expect(await covered(page, '[data-testid="inline-confirm"] > *')).toEqual([]);
}

async function expectReadableConfirm(page: Page, row: Locator, ellipsized: string[] = []): Promise<void> {
  const before = await rowBoxes(page);
  await page.keyboard.press(DROP);
  await expectWholeConfirm(page, row, ellipsized);
  expect(await rowBoxes(page)).toEqual(before);
}

function confirmLayout(row: Locator): Promise<string[]> {
  return row.getByTestId('inline-confirm').evaluate((el) =>
    [el, el.querySelector('.q')!, el.querySelector('.tail')!].map((e) => {
      const b = e.getBoundingClientRect();
      return `${b.x},${b.y},${b.height}`;
    }),
  );
}

async function expectSameConfirmThroughToasts(
  page: Page,
  row: Locator,
  ellipsized: string[] = [],
): Promise<void> {
  await expectReadableConfirm(page, row, ellipsized);
  const layout = await confirmLayout(row);
  await threeToasts(page);
  await expectWholeConfirm(page, row, ellipsized);
  expect(await confirmLayout(row)).toEqual(layout);
  await page.evaluate(() => window.__kelta!.stores.toasts.clear());
  await expect(page.getByTestId('toasts').locator('.k-toast')).toHaveCount(0);
  await expectWholeConfirm(page, row, ellipsized);
  expect(await confirmLayout(row)).toEqual(layout);
}

for (const locale of ['en-US', 'de-DE', 'fr-FR']) {
  test.describe(`in ${locale}`, () => {
    test.use({ locale });

    for (const [width, height] of [
      [1440, 900],
      [1280, 800],
      [1000, 700],
      [900, 600],
    ] as const) {
      test(`at ${width}x${height} a Home row's drop confirmation stays readable while a toast shows (#985)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        const shop = await selectShopRow(page);
        await threeToasts(page);
        await expectReadableConfirm(page, shop);
      });

      test(`at ${width}x${height} a Home row's drop confirmation is readable without a toast and keeps its layout (#987)`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height });
        const shop = await selectShopRow(page);
        await expectSameConfirmThroughToasts(page, shop);
      });
    }
  });
}

test.describe('with a long keyless title in de-DE', () => {
  test.use({ locale: 'de-DE' });

  for (const toasted of [true, false]) {
    test(`only the title inside the drop question is cut, ${toasted ? 'with' : 'without'} a toast (#985, #987)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 900, height: 600 });
      await page.addInitScript((id) => {
        window.__keltaMockInit = (state) => {
          const s = state.sessions.find((x) => x.id === id)!;
          s.work_item_id = null;
          s.title = 'Fix the flaky login rate limiter test on CI and on the release runners too'.repeat(2);
        };
      }, SESSIONS.shopClaude);
      const shop = await selectShopRow(page);
      if (toasted) await threeToasts(page);
      await expectReadableConfirm(page, shop, ['what']);
      const suffix = shop.getByTestId('inline-confirm').locator('.q > :last-child');
      await expect(suffix).toHaveText(' verwerfen?');
      await expect(suffix).toBeInViewport({ ratio: 1 });
    });
  }
});
