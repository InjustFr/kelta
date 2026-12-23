import { expect, test, type Page } from '@playwright/test';

import { boot, cssColor, dispatch, SESSIONS, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const PANES = [
  ['inbox.open', 'inbox-pane'],
  ['tickets.open', 'tickets-pane'],
  ['reviews.open', 'reviews-pane'],
] as const;

async function open(page: Page, cmd: string, id: string): Promise<void> {
  await dispatch(page, cmd);
  await expect(page.getByTestId(id).locator('.k-signal-row').first()).toBeVisible();
  if (id === 'reviews-pane') await expect(page.getByTestId(id).locator('.files .add').first()).toBeVisible();
  await page.mouse.move(0, 0);
}

function lowContrast(page: Page, id: string): Promise<string[]> {
  return page.getByTestId(id).evaluate((root) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    type Rgba = [number, number, number, number];
    const rgba = (css: string): Rgba => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255];
    };
    const over = (top: Rgba, under: Rgba): Rgba => {
      const a = top[3] + under[3] * (1 - top[3]);
      const mix = (i: 0 | 1 | 2): number => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / (a || 1);
      return [mix(0), mix(1), mix(2), a];
    };
    const ground = (el: Element): Rgba => {
      const layers: Rgba[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        const c = rgba(getComputedStyle(e).backgroundColor);
        if (c[3] > 0) layers.push(c);
        if (c[3] === 1) break;
      }
      return layers.reduceRight((under, top) => over(top, under), [255, 255, 255, 1] as Rgba);
    };
    const lum = ([r, g, b]: Rgba): number => {
      const l = (v: number): number => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * l(r) + 0.7152 * l(g) + 0.0722 * l(b);
    };
    const ratio = (a: Rgba, b: Rgba): number => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };

    const bad: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent?.trim();
      const el = n.parentElement;
      if (!text || !el || el.closest('svg, [aria-hidden="true"]')) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const bg = ground(el);
      const fg = over(rgba(getComputedStyle(el).color), bg);
      const r = ratio(fg, bg);
      if (r < 4.5) bad.push(`${text.slice(0, 40)} ${r.toFixed(2)}`);
    }
    return bad;
  });
}

for (const colorScheme of ['light', 'dark'] as const)
  test(`every text in the Queue, Tickets and Pull requests reads at 4.5:1 on its background, ${colorScheme} (#762)`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page);
    for (const [cmd, id] of PANES) {
      await open(page, cmd, id);
      expect(await lowContrast(page, id), id).toEqual([]);
    }
  });

test('amber marks only Needs you and Your turn rows; ages, Backlog and Approved stay ink (#762)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  const signal = await Promise.all(
    ['--signal', '--signal-text', '--signal-mark', '--signal-wash'].map((v) => cssColor(page, `var(${v})`)),
  );
  for (const [cmd, id] of PANES) {
    await open(page, cmd, id);
    const pane = page.getByTestId(id);
    const stray = await pane.evaluate((root, amber) => {
      const out: string[] = [];
      for (const row of root.querySelectorAll('.k-signal-row')) {
        const decision = !!row.querySelector('.k-state[data-state="needs"], .k-state[data-state="turn"]');
        for (const e of [row, ...row.querySelectorAll('*')]) {
          const s = getComputedStyle(e);
          const isAmber = [s.color, s.backgroundColor, s.fill, s.stroke, s.borderTopColor].some((c) =>
            amber.includes(c),
          );
          if (isAmber && (!decision || e.matches('[data-age], .age')))
            out.push(
              `${row.getAttribute('data-row') ?? row.getAttribute('data-key')} ${e.getAttribute('class')}`,
            );
        }
      }
      return out;
    }, signal);
    expect(stray, id).toEqual([]);
  }
  await open(page, 'inbox.open', 'inbox-pane');
  const queue = page.getByTestId('inbox-pane');
  const decision = '.k-state[data-state="needs"], .k-state[data-state="turn"]';
  await expect(
    queue
      .locator('.k-signal-row')
      .filter({ has: page.locator(decision) })
      .first(),
  ).toBeVisible();
  await expect(
    queue
      .locator('.k-signal-row')
      .filter({ hasNot: page.locator(decision) })
      .first(),
  ).toBeVisible();
});

test('the tracker views speak the Signal words (#762)', async ({ page }) => {
  await boot(page);
  for (const [cmd, id] of PANES) {
    await open(page, cmd, id);
    await expect(page.getByTestId(id)).not.toContainText(/[Yy]our move|In the queue|Claude replied/);
  }
  await open(page, 'inbox.open', 'inbox-pane');
  await expect(page.getByTestId('now-header')).toContainText(/\d+ yours/);
});

test('the Queue shows 8 rows at 1000x700 under one header row that names it once (#763)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 700 });
  await boot(page);
  await dispatch(page, 'inbox.open');
  const pane = page.getByTestId('inbox-pane');
  await expect(pane.locator('.k-signal-row').first()).toBeVisible();
  const shown = await pane.locator('.list').evaluate((list) => {
    const bottom = Math.min(list.getBoundingClientRect().bottom, window.innerHeight);
    return [...list.querySelectorAll('[data-row]')].filter(
      (r) => r.getBoundingClientRect().top + 24 <= bottom,
    ).length;
  });
  expect(shown).toBeGreaterThanOrEqual(8);
  await expect(page.getByText('Queue', { exact: true })).toHaveCount(1);
  await expect(pane.getByTestId('filter-bar')).toContainText(/\d+ yours/);
});

test('a failed row keeps the neutral next step, and the PR card says who it waits on in ink (#782)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await boot(page);
  await open(page, 'inbox.open', 'inbox-pane');
  const ink = await cssColor(page, 'var(--ink-1)');
  for (const label of ['Fix with Claude', 'Retry updating the ticket']) {
    const act = page.getByTestId('inbox-pane').locator('[data-next]', { hasText: label }).first();
    await expect(act).toHaveCSS('color', ink);
    await expect(act).toHaveCSS('border-top-color', ink);
  }
  await dispatch(page, 'overview.open');
  await page.locator(`[data-testid="home-row"][data-id="${SESSIONS.billingClaude}"]`).click();
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Pull request' }).click();
  const wait = page.getByTestId('story-pr-reviewers').locator('.wait.late');
  await expect(wait).toContainText('waiting on');
  await expect(wait).toHaveCSS('color', ink);
});
