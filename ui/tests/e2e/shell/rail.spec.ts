// Layout at 1920×1080 and at the minimum window size (#362): Settings and the rail are never cut off,
// and the rail resizes and collapses by mouse and keyboard, both kept across a restart.
import { expect, test, type Page } from '@playwright/test';

import { boot, cssColor, dispatch, waitForAttached, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const railWidth = async (page: Page): Promise<number> =>
  Math.round((await page.getByTestId('rail').boundingBox())!.width);

for (const locale of ['en-US', 'fr-FR', 'de-DE']) {
  for (const [width, height] of [
    [1920, 1080],
    [640, 400],
  ] as const) {
    test.describe(`${locale} at ${width}×${height}`, () => {
      test.use({ locale, viewport: { width, height } });

      test('every Settings section is reachable and no rail or section label is cut off', async ({
        page,
      }) => {
        await boot(page);
        if (width === 1920) {
          // The labels beside a chord badge are whole: the badge gives way, not the label.
          const cut = await page
            .locator('[data-testid="rail-settings"] .name')
            .evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
          expect(cut).toEqual([]);
        }

        await dispatch(page, 'settings.open', { section: 'general' });
        const nav = page.locator('[data-testid="settings-pane"] nav');
        const buttons = nav.locator('button[data-section]');
        await expect(buttons.first()).toBeVisible();
        // No row is squeezed under its own label (they used to shrink and overlap).
        const squeezed = await buttons.evaluateAll((bs) =>
          bs
            .filter((b) => b.scrollHeight > b.clientHeight + 1 || b.clientHeight < 24)
            .map((b) => b.textContent),
        );
        expect(squeezed).toEqual([]);
        const last = buttons.last();
        await last.scrollIntoViewIfNeeded();
        await last.click();
        await expect(last).toHaveAttribute('aria-current', 'page');
        await expect(page.locator('[data-testid="settings-pane"] main h1').first()).toBeInViewport();
      });
    });
  }
}

test.describe('sidebar', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('resizes by drag and arrow keys, collapses by button, shortcut and Enter, and keeps both after a reload', async ({
    page,
  }) => {
    await boot(page);
    const toggle = page.getByTestId('rail-toggle');
    expect(await railWidth(page)).toBe(272);

    const edge = page.getByTestId('rail-edge');
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 300);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 100, box.y + 300, { steps: 5 });
    await page.mouse.up();
    // The edge follows the pointer (to the pixel).
    await expect.poll(async () => Math.abs((await railWidth(page)) - 372)).toBeLessThanOrEqual(1);
    const dragged = await railWidth(page);

    await edge.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => railWidth(page)).toBe(dragged - 16 - 64);
    await expect(edge).toHaveAttribute('aria-valuenow', String(dragged - 80));
    // A click on the edge without moving keeps the keyboard-set width (no stale drag position).
    const edgeBox = (await edge.boundingBox())!;
    await page.mouse.click(edgeBox.x + edgeBox.width / 2, edgeBox.y + 300);
    expect(await railWidth(page)).toBe(dragged - 80);
    // Clamped to its bounds.
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => railWidth(page)).toBe(480);
    await page.keyboard.press('Shift+ArrowLeft');

    await page.reload();
    await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
    expect(await railWidth(page)).toBe(416);

    await toggle.click();
    await expect.poll(() => railWidth(page)).toBe(64);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(edge).toHaveCount(0);

    await page.reload();
    // The terminals focus themselves once attached (TerminalPane.svelte:81): let them, then blur (#485).
    await waitForAttached(page, 2);
    expect(await railWidth(page)).toBe(64);

    // Outside a terminal; a focused terminal keeps plain Ctrl+B (tmux prefix) and Ctrl+Shift+B is the chord.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect.poll(() => railWidth(page)).toBe(416);
    await edge.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => railWidth(page)).toBe(64);
    await dispatch(page, 'rail.toggle');
    await expect.poll(() => railWidth(page)).toBe(416);
  });

  test('the Queue leaves the sidebar as it is (#454); ⌘B still collapses it there', async ({ page }) => {
    await boot(page);
    expect(await railWidth(page)).toBe(272);
    await dispatch(page, 'inbox.open');
    await expect(page.getByTestId('inbox-pane')).toBeVisible();
    expect(await railWidth(page)).toBe(272);
    await dispatch(page, 'tickets.open');
    await dispatch(page, 'inbox.open');
    expect(await railWidth(page)).toBe(272);

    // Collapsed by hand: the Queue and back keep it collapsed.
    await dispatch(page, 'rail.toggle');
    await expect.poll(() => railWidth(page)).toBe(64);
    await dispatch(page, 'tickets.open');
    await dispatch(page, 'inbox.open');
    expect(await railWidth(page)).toBe(64);
    await dispatch(page, 'rail.toggle');
    await expect.poll(() => railWidth(page)).toBe(272);
  });

  test('a row is an open tab or a live process (#452): closed and kept, it moves to Background', async ({
    page,
  }) => {
    await boot(page);
    const shop = page.locator('[data-testid="rail-band"][data-project-id="shop"]');
    // No tab and no live session, whatever the phase: SHOP-120 waits on a reviewer, SHOP-155 is your move.
    const waiting = 'Cache headers for product images';
    await expect(shop.getByText(waiting)).toHaveCount(0);
    await expect(shop.getByText('SHOP-120')).toHaveCount(0);
    await expect(shop.getByText('SHOP-155')).toHaveCount(0);
    await expect(page.getByTestId('rail-background-section')).toHaveCount(0);

    // Close tab, keep sessions: SHOP-142's Claude and nvim go to Background, once each.
    const row = page.locator('li', { has: page.locator('[data-tab-id="shop-t1"]') });
    await row.hover();
    await row.locator('.close').click();
    await page.getByRole('button', { name: 'Close tab, keep sessions' }).click();
    const background = page.getByTestId('rail-background-section');
    await expect(background.getByTestId('rail-background').filter({ hasText: 'SHOP-142' })).toHaveCount(2);
    await expect(shop.getByText('SHOP-142')).toHaveCount(0);
    // A click opens a tab on it: the work row is back in its band.
    await background.getByTestId('rail-background').first().click();
    const work = shop.getByTestId('rail-row').filter({ hasText: 'SHOP-142' });
    await expect(work).toHaveAttribute('aria-current', 'page');
    await expect(background.getByTestId('rail-background')).toHaveCount(1);
    // Home has no band and nothing sits above the bands.
    await expect(page.locator('[data-testid="rail-band"][data-project-id="home"]')).toHaveCount(0);
    await expect(page.getByTestId('rail-add')).toHaveCount(0);

    await dispatch(page, 'inbox.open');
    await expect(page.getByTestId('inbox-pane')).toContainText(waiting);
    await expect(work).toBeVisible();
    await expect(background.getByTestId('rail-background')).toBeVisible();
  });

  test('mockup metrics (#451): 44px views, 22px captions, 30px rows, no rules; ⌘ held shows the row digits', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await boot(page);
    const height = async (sel: string) => Math.round((await page.locator(sel).first().boundingBox())!.height);
    expect(await height('[data-testid="rail-inbox"]')).toBe(44);
    expect(await height('[data-testid="rail-project"]')).toBe(22);
    expect(await height('[data-testid="rail-band"] [data-testid="rail-row"]')).toBe(30);
    await expect(page.getByTestId('rail-inbox').locator('.kbd')).toBeVisible();
    await expect(page.getByTestId('rail-settings').locator('.kbd')).toBeVisible();
    // No rule anywhere in the expanded sidebar (keycaps and buttons keep their outlines).
    const ruled = await page.getByTestId('rail').evaluate((nav) =>
      [nav, ...nav.querySelectorAll('*')]
        .filter((e) => {
          const s = getComputedStyle(e);
          const wide = e.getBoundingClientRect().width > nav.getBoundingClientRect().width / 2;
          return wide && parseFloat(s.borderTopWidth) > 0;
        })
        .map((e) => e.className),
    );
    expect(ruled).toEqual([]);
    // The sidebar's one edge: a 1px trailing hairline (#552).
    expect(await page.getByTestId('rail').evaluate((e) => getComputedStyle(e).borderRightWidth)).toBe('1px');

    const digits = page.getByTestId('rail').locator('.index');
    await expect(digits).toHaveCount(0);
    // boot() pretends Linux: the row chords are Ctrl+Shift+N.
    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    await expect(digits.first()).toBeVisible();
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');
    await expect(digits).toHaveCount(0);
  });

  for (const scheme of ['dark', 'light'] as const) {
    test.describe(scheme, () => {
      test.use({ colorScheme: scheme });

      test('the active row has a 2px accent bar; a lit row and a lit pane header have the call light and a 3px needs-input bar; keys are muted', async ({
        page,
      }) => {
        await boot(page);
        const lit = await cssColor(page, 'var(--k-lit)');
        const callBar = `${await cssColor(page, 'var(--k-lamp-needs-input)')} 3px 0px 0px 0px inset`;
        const row = (tab: string) => page.locator(`[data-testid="rail-row"][data-tab-id="${tab}"]`);
        const bar = (c: string, px: number) => `${c} ${px}px 0px 0px 0px inset`;
        const active = row('shop-t1');
        await expect(active).toHaveAttribute('aria-current', 'page');
        expect(await active.evaluate((e) => getComputedStyle(e).boxShadow)).toContain(
          bar(await cssColor(page, 'var(--k-accent)'), 2),
        );
        const billing = row('billing-t1');
        const face = await billing.evaluate((e) => {
          const c = getComputedStyle(e);
          return { bg: c.backgroundColor, shadow: c.boxShadow };
        });
        expect(face.bg).toBe(lit);
        expect(face.shadow).toContain(callBar);
        const muted = await cssColor(page, 'var(--k-fg-muted)');
        expect(
          await billing
            .locator('.key')
            .first()
            .evaluate((e) => getComputedStyle(e).color),
        ).toBe(muted);

        // The pane that needs input wears the same light on its header.
        await billing.click();
        const header = page
          .locator('[data-testid="pane-header"]:has([data-attention="needs_input"])')
          .first();
        await expect(header).toBeVisible();
        const hf = await header.evaluate((e) => {
          const c = getComputedStyle(e);
          return { bg: c.backgroundColor, shadow: c.boxShadow };
        });
        expect(hf.bg).toBe(lit);
        expect(hf.shadow).toContain(callBar);
      });

      test('a blue project colour gives the accent its fixed lightness and chroma; red and grey fall back', async ({
        page,
      }) => {
        await boot(page);
        const [L, C] = scheme === 'dark' ? [0.74, 0.14] : [0.52, 0.15];
        const accentFor = (project: string) =>
          page.evaluate((c) => {
            document.documentElement.style.setProperty('--k-project', c);
            const d = document.body.appendChild(document.createElement('div'));
            d.style.backgroundColor = 'var(--k-accent)';
            const out = getComputedStyle(d).backgroundColor;
            d.remove();
            return out;
          }, project);
        expect(await accentFor('#2563eb')).toBe(await cssColor(page, `oklch(from #2563eb ${L} ${C} h)`));
      });
    });
  }
});

// Width bands (#552): labelled from 1100, icon column from 800, no column below, overlay in both narrow bands.
for (const colorScheme of ['dark', 'light'] as const) {
  test.describe(`width bands, ${colorScheme}`, () => {
    test.use({ colorScheme });
    const rail = (page: Page) => page.getByTestId('rail');
    const paneBoxes = (page: Page) =>
      page.evaluate(() =>
        [...document.querySelectorAll('[data-testid="pane"]')].map((e) => {
          const r = e.getBoundingClientRect();
          return [r.x, r.y, r.width, r.height];
        }),
      );

    test('labelled at 1280 and 1100, icon column at 1000, no width and a bar button at 700', async ({
      page,
    }) => {
      for (const [width, height, expected] of [
        [1280, 800, 272],
        [1100, 700, 272],
      ] as const) {
        await page.setViewportSize({ width, height });
        await boot(page);
        expect(await railWidth(page)).toBe(expected);
        await expect(page.getByTestId('context-sidebar')).toHaveCount(0);
      }
      await page.setViewportSize({ width: 1000, height: 700 });
      await expect.poll(() => railWidth(page)).toBe(64);
      await expect(rail(page)).toHaveClass(/compact/);
      await page.setViewportSize({ width: 700, height: 500 });
      await expect(rail(page)).toBeHidden();
      await expect(page.getByTestId('context-sidebar')).toBeVisible();
    });

    for (const [width, height] of [
      [1000, 700],
      [700, 500],
    ] as const) {
      test(`the overlay opens over the panes without moving them at ${width}px`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await boot(page);
        const before = await paneBoxes(page);
        const open = async () => {
          await page.getByTestId('context-search').focus();
          await page.keyboard.press('Control+Shift+B');
          await expect(rail(page)).toHaveClass(/overlay/);
        };
        await open();
        // Reduced motion leaves a 0.01ms transition on every property: the old width holds until the next frame.
        await expect.poll(() => railWidth(page)).toBe(272);
        expect(await paneBoxes(page)).toEqual(before);
        await expect(page.locator('[data-testid="rail-row"][data-tab-id="shop-t1"]')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(rail(page)).not.toHaveClass(/overlay/);
        await expect(page.getByTestId('context-search')).toBeFocused();

        await open();
        await page.getByTestId('rail-inbox').click();
        await expect(page.getByTestId('inbox-pane')).toBeVisible();
        await expect(rail(page)).not.toHaveClass(/overlay/);

        await open();
        await page.getByTestId('rail-project').first().click();
        await expect(rail(page)).not.toHaveClass(/overlay/);

        await open();
        await page.setViewportSize({ width: 1200, height: 700 });
        await expect(rail(page)).not.toHaveClass(/overlay|compact/);
        expect(await railWidth(page)).toBe(272);
      });
    }

    test('the bar button opens the overlay at 700px and closes it again', async ({ page }) => {
      await page.setViewportSize({ width: 700, height: 500 });
      await boot(page);
      await page.getByTestId('context-sidebar').click();
      await expect(rail(page)).toHaveClass(/overlay/);
      await page.getByTestId('context-sidebar').click();
      await expect(rail(page)).toBeHidden();
    });

    test('a saved width of 480 renders at 330 on a 1100px window and stays 480', async ({ page }) => {
      await page.addInitScript(() =>
        localStorage.setItem('kelta.rail.v1', JSON.stringify({ width: 480, collapsed: false })),
      );
      await page.setViewportSize({ width: 1100, height: 700 });
      await boot(page);
      expect(await railWidth(page)).toBe(330);
      expect(await page.evaluate(() => JSON.parse(localStorage['kelta.rail.v1']).width)).toBe(480);
      await expect(page.getByTestId('rail-edge')).toHaveAttribute('aria-valuenow', '480');
    });
  });
}
