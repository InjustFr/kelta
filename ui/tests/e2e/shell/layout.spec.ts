import { expect, test, type Page } from '@playwright/test';

import {
  boot,
  callLog,
  callsOf,
  clippedText,
  cssColor,
  customChrome,
  dispatch,
  SESSIONS,
  waitForAttached,
  withTracker,
} from './helpers';

test.use({ viewport: { width: 1440, height: 900 } });

test.beforeEach(({ page }) => withTracker(page));

const panes = (page: Page) => page.locator('[data-testid="workspace"] [data-testid="pane"]');

async function paneWidths(page: Page): Promise<number[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="pane"]')].map((e) => e.getBoundingClientRect().width),
  );
}

test.describe('layout', () => {
  test('split right spawns a shell and adds a pane; the new pane is focused', async ({ page }) => {
    await boot(page);
    await expect(panes(page)).toHaveCount(2);
    await dispatch(page, 'pane.split_right');
    await expect(panes(page)).toHaveCount(3);
    await waitForAttached(page, 3);
    expect((await callsOf(page, 'session_spawn')).length).toBe(1);
    const spawn = (await callsOf(page, 'session_spawn'))[0]!.args as {
      req: { kind: { type: string }; cwd: string };
    };
    expect(spawn.req.kind).toEqual({ type: 'shell' });
    expect(spawn.req.cwd).toBe('/Users/ada/code/shop-api.worktrees/SHOP-142');
    await expect(panes(page).nth(1)).toHaveAttribute('data-focused', 'true');
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'false');
    expect((await callsOf(page, 'session_attach')).length).toBe(3);
    await expect.poll(async () => (await callsOf(page, 'layout_save')).length).toBeGreaterThan(0);
  });

  test('split down stacks panes', async ({ page }) => {
    await boot(page);
    await dispatch(page, 'pane.split_down');
    await expect(panes(page)).toHaveCount(3);
    const boxes = await page.evaluate(() =>
      [...document.querySelectorAll('[data-testid="pane"]')].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      }),
    );
    expect(boxes[0]!.x).toBe(boxes[1]!.x);
    expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
  });

  test('dragging a gutter resizes panes; ratios stay above 5 %', async ({ page }) => {
    await boot(page);
    const gutter = page.getByTestId('gutter').first();
    // Actionability waits for a stable box over two frames: the area's bound width (px to ratio in Gutter) has caught up.
    await gutter.hover();
    const [w0, w1] = await paneWidths(page);
    const box = (await gutter.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 200, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await paneWidths(page))[0]).toBeGreaterThan(w0! + 150);
    const [a, b] = await paneWidths(page);
    expect(a! + b!).toBeCloseTo(w0! + w1!, 0);

    const g2 = (await gutter.boundingBox())!;
    await page.mouse.move(g2.x + g2.width / 2, g2.y + g2.height / 2);
    await page.mouse.down();
    await page.mouse.move(g2.x + 5000, g2.y + g2.height / 2, { steps: 4 });
    await page.mouse.up();
    const ratio = await page.evaluate(() => {
      const layout = window.__kelta!.stores.layout.get('shop')!;
      const root = layout.tabs[0]!.root;
      return root.type === 'split' ? root.ratios : [];
    });
    expect(ratio[1]).toBeGreaterThanOrEqual(0.05 - 1e-6);
    expect(ratio[0]! + ratio[1]!).toBeCloseTo(1, 5);
    await expect.poll(async () => (await callsOf(page, 'layout_save')).length).toBeGreaterThan(0);
    expect((await callsOf(page, 'layout_save')).length).toBeLessThanOrEqual(2);
  });

  test('keyboard resize on the focused gutter', async ({ page }) => {
    await boot(page);
    const [w0] = await paneWidths(page);
    const gutter = page.getByTestId('gutter').first();
    await gutter.press('ArrowRight');
    await gutter.press('ArrowRight');
    await expect.poll(async () => (await paneWidths(page))[0]).toBeGreaterThan(w0!);
  });

  test('zoom hides siblings without detaching them; close keeps sessions running', async ({ page }) => {
    await boot(page);
    await dispatch(page, 'pane.zoom');
    await expect(page.locator('[data-testid="pane"]:visible')).toHaveCount(1);
    await expect(page.getByTestId('gutter')).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const pane = document.querySelector('[data-testid="pane"]:not(.hidden)')!.getBoundingClientRect();
          const area = document.querySelector('[data-testid="panes"]')!.getBoundingClientRect();
          return pane.width - (area.width - 8);
        }),
      )
      .toBeGreaterThan(0);
    await dispatch(page, 'pane.zoom');
    await expect(page.locator('[data-testid="pane"]:visible')).toHaveCount(2);

    const closing = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await closing;
    await expect(panes(page)).toHaveCount(1);
    expect((await callLog(page)).filter((c) => c.cmd === 'session_kill')).toEqual([]);
    const alive = await page.evaluate(
      () => window.__kelta!.stores.sessions.forProject('shop').filter((s) => s.lifecycle === 'live').length,
    );
    expect(alive).toBe(4);
    const last = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await last;
    await expect(
      page.locator('[data-testid="sidebar-session"][data-project-id="shop"][data-tab-id]'),
    ).toHaveCount(3);
  });

  test('closed sessions stay in the palette and open in place on their page', async ({ page }) => {
    await boot(page);
    const closing = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await closing;
    await expect(panes(page)).toHaveCount(1);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('SHOP-142');
    await page
      .locator('[data-testid="palette-item"][data-group="Work"]')
      .filter({ hasText: 'SHOP-142' })
      .first()
      .click();
    await expect(page.getByTestId('session-page')).toBeVisible();
    await expect(page.getByTestId('session-centre').getByTestId('terminal-pane')).toBeVisible();
    await waitForAttached(page, 1);
  });

  test('closing a pane with a live session asks: cancel, kill or move to background', async ({ page }) => {
    await boot(page);
    const live = () =>
      page.evaluate(() =>
        window
          .__kelta!.stores.sessions.forProject('shop')
          .filter((s) => s.lifecycle === 'live')
          .map((s) => s.id),
      );
    const before = await live();
    const closing = dispatch(page, 'pane.close');
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await closing;
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(panes(page)).toHaveCount(2);
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'true');
    expect(await live()).toEqual(before);

    await panes(page).nth(1).getByTestId('pane-header').click({ button: 'right' });
    await page
      .getByRole('menuitem')
      .filter({ has: page.locator('.label', { hasText: /^Close$/ }) })
      .click();
    await page.getByTestId('confirm-kill').click();
    await expect(panes(page)).toHaveCount(1);
    await expect.poll(async () => (await callsOf(page, 'session_kill')).length).toBe(1);

    const closeTab = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await closeTab;
    await expect(
      page.locator('[data-testid="sidebar-session"][data-project-id="shop"][data-tab-id]'),
    ).toHaveCount(3);
    expect((await callsOf(page, 'session_kill')).length).toBe(1);
  });

  test('focus moves with the pane focus actions', async ({ page }) => {
    await boot(page);
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'true');
    await dispatch(page, 'pane.focus_right');
    await expect(panes(page).nth(1)).toHaveAttribute('data-focused', 'true');
    await dispatch(page, 'pane.focus_left');
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'true');
  });

  test('panes sit flush: radius 0, no ring, one 1px line between neighbours; the focused label row has the project colour top line', async ({
    page,
  }) => {
    await boot(page);
    const sections = panes(page).locator('section.pane');
    for (const s of await sections.all()) {
      const css = await s.evaluate((e) => {
        const c = getComputedStyle(e);
        return { r: c.borderRadius, b: c.boxShadow };
      });
      expect(css).toEqual({ r: '0px', b: 'none' });
    }
    const border = await cssColor(page, 'var(--k-border)');
    const edge = (i: number) =>
      panes(page)
        .nth(i)
        .evaluate((e) => {
          const c = getComputedStyle(e);
          return { w: c.borderLeftWidth, c: c.borderLeftColor };
        });
    expect(await edge(1)).toEqual({ w: '1px', c: border });
    expect((await edge(0)).w).toBe('0px');
    const [b0, b1] = await Promise.all([sections.nth(0).boundingBox(), sections.nth(1).boundingBox()]);
    expect(b1!.x - (b0!.x + b0!.width)).toBe(1);
    const accentLine = `${await cssColor(page, 'var(--k-accent)')} 0px 2px 0px 0px inset`;
    const shadow = (i: number) =>
      panes(page)
        .nth(i)
        .getByTestId('pane-header')
        .evaluate((e) => getComputedStyle(e).boxShadow);
    expect(await shadow(0)).toContain(accentLine);
    expect(await shadow(1)).not.toContain(accentLine);
    await dispatch(page, 'pane.focus_right');
    await expect.poll(() => shadow(1)).toContain(accentLine);
    expect(await shadow(0)).not.toContain(accentLine);
  });

  test('rail rows: next/prev, middle click closes, live sessions ask first', async ({ page }) => {
    await boot(page);
    const tabs = page.locator('[data-testid="sidebar-session"][data-project-id="shop"][data-tab-id]');
    await expect(tabs).toHaveCount(4);
    await tabs.nth(0).click();
    await expect(tabs.nth(0)).toHaveAttribute('aria-current', 'page');
    await dispatch(page, 'tab.next');
    await expect(tabs.nth(1)).toHaveAttribute('aria-current', 'page');
    await dispatch(page, 'tab.prev');
    await expect(tabs.nth(0)).toHaveAttribute('aria-current', 'page');
    await tabs.nth(3).click({ button: 'middle' });
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-keep').click();
    await expect(tabs).toHaveCount(3);
    await tabs.nth(1).click({ button: 'middle' });
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-keep').click();
    await expect(tabs).toHaveCount(1);
    await tabs.nth(0).click({ button: 'middle' });
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(page.getByTestId('session-page')).toHaveCount(0);
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
  });
});

for (const colorScheme of ['dark', 'light'] as const) {
  test.describe(`minimum window 640x400, ${colorScheme}`, () => {
    test.use({ viewport: { width: 640, height: 400 }, colorScheme });

    test('every place fits: no horizontal scroll, the view header and the Settings button in view', async ({
      page,
    }) => {
      await boot(page);
      const places: [string, () => Promise<void>][] = [
        ['work tab', async () => {}],
        ['queue', () => dispatch(page, 'inbox.open')],
        ['tickets list', () => dispatch(page, 'tickets.open')],
        ['tickets board', () => dispatch(page, 'tickets.board')],
        ['pull requests', () => dispatch(page, 'reviews.open')],
        ['settings', () => dispatch(page, 'settings.open', { section: 'general' })],
        [
          'home pane',
          () =>
            page.evaluate(() => {
              window.__kelta!.stores.layout.open('shop', {
                content: { kind: 'overview' },
                placement: 'new_tab',
                focus: true,
                tab_title: null,
                work_item_id: null,
              });
            }),
        ],
      ];
      for (const [name, go] of places) {
        await go();
        await page.waitForTimeout(0);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `${name}: horizontal scroll`).toBeLessThanOrEqual(0);
        await expect(page.getByTestId('app-header'), name).toBeInViewport({ ratio: 1 });
        if (name !== 'work tab')
          await expect(page.getByTestId('view-header'), name).toBeInViewport({ ratio: 1 });
        if (name === 'work tab') {
          await page.getByTestId('header-settings-open').scrollIntoViewIfNeeded();
          await expect(page.getByTestId('header-settings-open'), name).toBeInViewport({ ratio: 1 });
        }
      }
    });

    test('the usage note on: the sidebar scrolls to the Settings button (#630)', async ({ page }) => {
      await page.setViewportSize({ width: 640, height: 240 });
      await customChrome(page);
      await boot(page, 'macos', { home: true });
      await page.locator(`[id="home-row-${SESSIONS.shopClaude}"]`).click();
      await page.getByTestId('session-page').waitFor();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('Meta+B');
      await expect(page.getByTestId('sidebar-usage')).toContainText(/Claude \d+\/\d+/);
      const settings = page.getByTestId('header-settings-open');
      expect((await page.getByTestId('sidebar-session').first().boundingBox())!.height).toBe(32);
      await settings.scrollIntoViewIfNeeded();
      await expect(settings).toBeInViewport({ ratio: 1 });
      expect(await page.getByTestId('app-header').evaluate((e) => getComputedStyle(e).paddingLeft)).toBe(
        '80px',
      );
      const [edge, sidebar] = await Promise.all(
        ['sidebar-edge', 'sidebar'].map((id) => page.getByTestId(id).boundingBox()),
      );
      expect(edge!.height).toBe(sidebar!.height);
    });
  });
}

for (const [width, height] of [
  [640, 400],
  [1100, 720],
  [1920, 1080],
] as const) {
  test(`nothing is cut off and the window itself never scrolls at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await boot(page);
    const views = [
      ['overview.open', 'home-pane'],
      ['inbox.open', 'inbox-pane'],
      ['tickets.open', 'tickets-pane'],
      ['reviews.open', 'reviews-pane'],
      ['settings.open', 'settings-pane'],
    ] as const;
    for (const [action, pane] of views) {
      await dispatch(page, action);
      await page.getByTestId(pane).waitFor();
      await expect.poll(() => clippedText(page, pane), pane).toEqual([]);
      await page.mouse.move(width / 2, height / 2);
      await page.mouse.wheel(0, 2000);
      expect(await page.evaluate(() => document.documentElement.scrollTop), pane).toBe(0);
    }
  });
}
