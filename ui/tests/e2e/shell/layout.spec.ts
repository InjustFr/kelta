// Split, resize, zoom and close on the mock layout (ARCH §5.1).
import { expect, test, type Page } from '@playwright/test';

import {
  boot,
  callLog,
  callsOf,
  cssColor,
  customChrome,
  dispatch,
  waitForAttached,
  withTracker,
} from './helpers';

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
    // The cwd follows the focused session.
    expect(spawn.req.cwd).toBe('/Users/ada/code/shop-api.worktrees/SHOP-142');
    // The new pane sits right of the focused one and takes the focus.
    await expect(panes(page).nth(1)).toHaveAttribute('data-focused', 'true');
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'false');
    // Existing views were not re-attached by the structural change (flat, keyed DOM).
    expect((await callsOf(page, 'session_attach')).length).toBe(3);
    // The layout is persisted (debounced) with the optimistic rev.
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
    // The first pane was split vertically: same x, stacked.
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

    // Dragging far beyond the edge clamps at 5 %.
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
    // Resizing is saved (debounced one-shot), not per pointer move.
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
    // Polled: the terminal refits after the zoom.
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
    // The closed pane's session is still a background session of the project.
    const alive = await page.evaluate(
      () => window.__kelta!.stores.sessions.forProject('shop').filter((s) => s.lifecycle === 'live').length,
    );
    expect(alive).toBe(4);
    // The last pane of the tab closes the tab.
    const last = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await last;
    await expect(page.locator('[data-testid="sidebar-tab"][data-project-id="shop"]')).toHaveCount(2);
  });

  test('closed sessions stay in the palette and reopen in a new tab', async ({ page }) => {
    await boot(page);
    const closing = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await closing;
    await expect(panes(page)).toHaveCount(1);
    await page.keyboard.press('Control+Shift+K');
    await page.getByTestId('palette-input').fill('shop claude');
    await expect(page.getByTestId('palette-item').first()).toContainText('claude');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-testid="sidebar-tab"][data-project-id="shop"]')).toHaveCount(4);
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
    // Cancel (Escape) from the keyboard action: the pane stays open and focused.
    const closing = dispatch(page, 'pane.close');
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await closing;
    await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
    await expect(panes(page)).toHaveCount(2);
    await expect(panes(page).nth(0)).toHaveAttribute('data-focused', 'true');
    expect(await live()).toEqual(before);

    // Kill from the pane menu Close: the pane closes and its session is stopped.
    await panes(page).first().getByTestId('pane-header').click({ button: 'right' });
    await page
      .getByRole('menuitem')
      .filter({ has: page.locator('.label', { hasText: /^Close$/ }) })
      .click();
    await page.getByTestId('confirm-kill').click();
    await expect(panes(page)).toHaveCount(1);
    await expect.poll(async () => (await callsOf(page, 'session_kill')).length).toBe(1);

    // Move to background from the keyboard action: the tab closes, the session keeps running.
    const closeTab = dispatch(page, 'pane.close');
    await page.getByTestId('confirm-background').click();
    await closeTab;
    await expect(page.locator('[data-testid="sidebar-tab"][data-project-id="shop"]')).toHaveCount(2);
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
    const projectColor = await panes(page)
      .first()
      .getByTestId('pane-header')
      .evaluate((e) => getComputedStyle(e).getPropertyValue('--project-color').trim());
    const accentLine = `${await cssColor(page, projectColor)} 0px 2px 0px 0px inset`;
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
    const tabs = page.locator('[data-testid="sidebar-tab"][data-project-id="shop"]');
    await expect(tabs).toHaveCount(3);
    await dispatch(page, 'tab.next');
    await expect(tabs.nth(1)).toHaveAttribute('aria-current', 'page');
    await dispatch(page, 'tab.prev');
    await expect(tabs.nth(0)).toHaveAttribute('aria-current', 'page');
    // The Board tab has no process: it closes without a question.
    await tabs.nth(2).click({ button: 'middle' });
    await expect(tabs).toHaveCount(2);
    // The Shell tab has two live sessions: confirmation first.
    await tabs.nth(1).click({ button: 'middle' });
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-keep').click();
    await expect(tabs).toHaveCount(1);
    expect((await callsOf(page, 'session_kill')).length).toBe(0);
  });
});

// The minimum window (#552): every place stays usable, nothing scrolls the shell sideways.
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
          'overview pane',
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
        await expect(page.getByTestId('view-header'), name).toBeInViewport({ ratio: 1 });
        // Reachable: the rows keep 32px, so a sidebar that does not fit scrolls (#630). Only the Terminals view has one.
        if (name === 'work tab') {
          await page.getByTestId('sidebar-settings').scrollIntoViewIfNeeded();
          await expect(page.getByTestId('sidebar-settings'), name).toBeInViewport({ ratio: 1 });
        }
      }
    });

    test('the usage note on: the sidebar scrolls to the Settings button (#630)', async ({ page }) => {
      await page.setViewportSize({ width: 640, height: 240 }); // shorter than the fixed rows: the mock has fewer of them than a real session
      await customChrome(page);
      await boot(page, 'macos');
      await expect(page.getByTestId('sidebar-usage')).toContainText(/Claude \d+\/\d+/);
      const settings = page.getByTestId('sidebar-settings');
      expect((await page.getByTestId('sidebar-tab').first().boundingBox())!.height).toBe(32); // rows keep their height, the body scrolls
      await expect(settings).not.toBeInViewport({ ratio: 1 });
      await settings.scrollIntoViewIfNeeded();
      await expect(settings).toBeInViewport({ ratio: 1 });
      // The traffic lights sit over the app header's left 80px.
      expect(await page.getByTestId('app-header').evaluate((e) => getComputedStyle(e).paddingLeft)).toBe(
        '80px',
      );
      // The edge stays on the sidebar's full height while its body scrolls.
      const [edge, sidebar] = await Promise.all(
        ['sidebar-edge', 'sidebar'].map((id) => page.getByTestId(id).boundingBox()),
      );
      expect(edge!.height).toBe(sidebar!.height);
    });
  });
}
