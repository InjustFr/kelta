// The Terminals list (#573, #655): one row per open tab, its title and status word; ⌘B hides it. Also: Settings stays reachable and uncut at 1920×1080 and 640×400.
import { expect, test, type Locator, type Page } from '@playwright/test';

import { activeProject, boot, cssColor, dispatch, SESSIONS, waitForAttached, withTracker } from './helpers';

const width = async (page: Page): Promise<number> =>
  Math.round((await page.getByTestId('sidebar').boundingBox())!.width);

for (const locale of ['en-US', 'fr-FR', 'de-DE']) {
  for (const [w, h] of [
    [1920, 1080],
    [640, 400],
  ] as const) {
    test.describe(`${locale} at ${w}×${h}`, () => {
      test.use({ locale, viewport: { width: w, height: h } });

      test('every Settings section is reachable and no section label is cut off', async ({ page }) => {
        await withTracker(page);
        await boot(page);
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
  test.use({ viewport: { width: 1440, height: 900 } });

  test('a tab row focuses its tab', async ({ page }) => {
    await boot(page);
    const row = page.locator('[data-testid="sidebar-tab"][data-tab-id="billing-t1"]');
    await row.click();
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(row).toHaveAttribute('aria-current', 'page');
    await expect(
      page.locator(
        '[data-testid="workspace"][data-project-id="billing"] [data-testid="pane"][data-focused="true"]',
      ),
    ).toHaveCount(1);
  });

  test('the ⌘3 chord goes to the third tab row', async ({ page }) => {
    await boot(page);
    const third = page.getByTestId('sidebar-tab').nth(2);
    // The terminals focus themselves once attached: blur, so the chord is not a terminal's (#485).
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+3');
    await expect(third).toHaveAttribute('aria-current', 'page');
    await expect(third).toHaveAttribute('data-tab-id', 'shop-t3');
  });

  test('resizes by drag and arrow keys within 200-360, ⌘B hides and shows it, both kept after a reload', async ({
    page,
  }) => {
    await boot(page);
    expect(await width(page)).toBe(264);

    const edge = page.getByTestId('sidebar-edge');
    const box = (await edge.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 300);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 60, box.y + 300, { steps: 5 });
    await page.mouse.up();
    // The edge follows the pointer (to the pixel).
    await expect.poll(async () => Math.abs((await width(page)) - 324)).toBeLessThanOrEqual(1);
    const dragged = await width(page);

    await edge.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => width(page)).toBe(dragged - 16 - 64);
    await expect(edge).toHaveAttribute('aria-valuenow', String(dragged - 80));
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => width(page)).toBe(360);
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => width(page)).toBe(200);
    await page.keyboard.press('Shift+ArrowRight');

    await page.reload();
    await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
    expect(await width(page)).toBe(264);

    // The terminals focus themselves once attached: let them, then blur (#485). Plain Ctrl+B is tmux's.
    await waitForAttached(page, 2);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect(page.getByTestId('sidebar')).toHaveCount(0);

    await page.reload();
    await waitForAttached(page, 2);
    await expect(page.getByTestId('sidebar')).toHaveCount(0);

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect.poll(() => width(page)).toBe(264);
  });

  test.describe('spacing (#626)', () => {
    test.use({ viewport: { width: 1440, height: 900 } });

    const box = async (loc: Locator) => (await loc.boundingBox())!;

    test('every row is 32px tall', async ({ page }) => {
      await withTracker(page);
      await boot(page);
      const rows = page.getByTestId('sidebar').locator('[data-nav], .note');
      expect(await rows.count()).toBeGreaterThan(8);
      for (const row of await rows.all()) expect((await box(row)).height).toBe(32);
    });

    test('rows are 2px apart and start 12px in', async ({ page }) => {
      await boot(page);
      const sidebar = await box(page.getByTestId('sidebar'));
      const tabs = page.getByTestId('sidebar-tab');
      const [a, b] = [await box(tabs.nth(0)), await box(tabs.nth(1))];
      expect(b.y - (a.y + a.height)).toBe(2);
      expect(a.x - sidebar.x).toBe(12);
    });

    test('the Settings gear sits in the row icon column (#630)', async ({ page }) => {
      await boot(page);
      const left = (loc: Locator) => loc.evaluate((e) => e.getBoundingClientRect().left);
      const gear = await left(page.getByTestId('sidebar-settings').locator('svg').first());
      expect(gear).toBe(await left(page.getByTestId('sidebar-tab').first().getByTestId('line-swatch')));
    });
  });

  test('Claude rows name their state in words', async ({ page }) => {
    await boot(page);
    const status = (tab: string) =>
      page.locator(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`).getByTestId('sidebar-tab-status');
    await expect(status('shop-t1')).toHaveText('Working');
    await expect(status('billing-t1')).toHaveText('Needs you');
  });

  test('a ticket-backed work item reads one title on the sidebar tab, the session header and the Home row', async ({
    page,
  }) => {
    await boot(page);
    const title = 'SHOP-142 Rate-limit login attempts';
    await expect(page.getByTestId('view-header-title')).toContainText(title);
    const tab = page.locator('[data-testid="sidebar-tab"][data-tab-id="shop-t1"]');
    await expect(tab).toHaveAttribute('aria-label', new RegExp(`^${title},`));
    await page.getByTestId('header-home').click();
    await expect(page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`)).toContainText(
      'SHOP-142 Rate-limit login attempts',
    );
  });

  test('Needs you is amber, Failed red, Working neither: mark and word (#766)', async ({ page }) => {
    await boot(page);
    const [needs, failed, muted] = await Promise.all(
      ['var(--k-sign-needs)', 'var(--k-sign-failed)', 'var(--k-sign-ink-2)'].map((v) => cssColor(page, v)),
    );
    const status = (tab: string) =>
      page.locator(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`).getByTestId('sidebar-tab-status');
    const colours = (tab: string) =>
      status(tab).evaluate((e) => [
        getComputedStyle(e).color,
        getComputedStyle(e.querySelector('.k-icon')!).color,
      ]);
    await expect(status('billing-t1')).toHaveText('Needs you');
    expect(await colours('billing-t1')).toEqual([needs, needs]);
    await expect(status('shop-t1')).toHaveText('Working');
    const working = await colours('shop-t1');
    expect(working[0]).toBe(muted);
    expect(working).not.toContain(needs);
    expect(working).not.toContain(failed);
    await page.evaluate((id) => {
      const mock = window.__keltaMock!;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      Object.assign(s, { status: 'error', lifecycle: 'live' });
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }, SESSIONS.shopClaude);
    await expect(status('shop-t1')).toHaveText('Failed');
    expect(await colours('shop-t1')).toEqual([failed, failed]);
  });

  test('rows titled Shell in different projects name their project (#766)', async ({ page }) => {
    await boot(page);
    const row = (tab: string) => page.locator(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`);
    for (const [tab, name] of [
      ['shop-t2', 'Shop'],
      ['kt-t2', 'Kelta tools'],
      ['home-t1', 'Home'],
    ] as const) {
      await expect(row(tab).locator('.name')).toHaveText('Shell');
      await expect(row(tab).getByTestId('sidebar-tab-project')).toHaveText(name);
      await expect(row(tab)).toHaveAttribute('aria-label', `Shell, ${name}`);
    }
    await expect(row('shop-t3').getByTestId('sidebar-tab-project')).toHaveCount(0);
    await expect(row('billing-t1')).toHaveAttribute('aria-label', /, Billing, Needs you$/);
  });

  test('a twin row that also has a state keeps its title readable at the minimum width (#766)', async ({
    page,
  }) => {
    await boot(page);
    await page.evaluate((id) => {
      const mock = window.__keltaMock!;
      const tab = window.__kelta!.stores.layout.get('shop')!.tabs.find((t) => t.id === 'shop-t1')!;
      tab.work_item_id = null;
      const s = mock.state.sessions.find((x) => x.id === id)!;
      Object.assign(s, { title: 'Shell', status: 'needs_input', attention: 'needs_input', seen: false });
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }, SESSIONS.shopClaude);
    const edge = page.getByTestId('sidebar-edge');
    await edge.focus();
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => width(page)).toBe(200);
    const row = page.locator('[data-testid="sidebar-tab"][data-tab-id="shop-t1"]');
    await expect(row.getByTestId('sidebar-tab-project')).toHaveText('Shop');
    await expect(row.getByTestId('sidebar-tab-status')).toHaveText('Needs you');
    const name = await row
      .locator('.name')
      .evaluate((e) => ({ w: e.clientWidth, cut: e.scrollWidth > e.clientWidth }));
    expect(name.w).toBeGreaterThanOrEqual(40);
    expect(name.cut).toBe(false);
  });

  test('no row is titled Overview; the tickets and pull requests tab is named after its view', async ({
    page,
  }) => {
    await boot(page);
    await expect(page.getByTestId('sidebar-tab').filter({ hasText: 'Overview' })).toHaveCount(0);
    await dispatch(page, 'tickets.overview');
    await expect(page.locator('[data-testid="sidebar-tab"][data-tab-id="overview"] .name')).toHaveText(
      'Tickets and pull requests',
    );
  });

  test('the controls on the boot screen: Settings and the tab rows', async ({ page }) => {
    await boot(page);
    // The §0 audit: visible buttons, inputs, selects, tabs and links.
    const counts = await page.getByTestId('sidebar').evaluate((root) => {
      const out: Record<string, number> = {};
      for (const e of root.querySelectorAll<HTMLElement>('button, input, select, [role="tab"], a[href]')) {
        if (e.offsetParent === null) continue;
        const id = e.dataset.testid ?? e.tagName;
        out[id] = (out[id] ?? 0) + 1;
      }
      return out;
    });
    expect(counts).toEqual({
      'sidebar-settings': 1,
      'sidebar-tab': 9,
    });
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

    test('the sidebar is dark and its text meets 4.5:1', async ({ page }) => {
      await boot(page);
      const sign = await cssColor(page, 'var(--k-sign)');
      expect(await page.getByTestId('sidebar').evaluate((e) => getComputedStyle(e).backgroundColor)).toBe(
        sign,
      );
      const low = await page.getByTestId('sidebar').evaluate((root) => {
        const lum = (c: string): number => {
          const [r, g, b] = (c.match(/[\d.]+/g) ?? []).slice(0, 3).map((v) => {
            const s = Number(v) / 255;
            return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
          }) as [number, number, number];
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const opaque = (c: string): boolean => /^rgb\(/.test(c) || /,\s*1\)$/.test(c);
        const bad: string[] = [];
        for (const el of root.querySelectorAll<HTMLElement>('*')) {
          const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
          if (!own || el.offsetParent === null) continue;
          let bgEl: HTMLElement | null = el;
          while (bgEl && !opaque(getComputedStyle(bgEl).backgroundColor)) bgEl = bgEl.parentElement;
          const a = lum(getComputedStyle(el).color);
          const b = lum(getComputedStyle(bgEl ?? root).backgroundColor);
          const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
          if (ratio < 4.5) bad.push(`${el.textContent!.trim()} ${ratio.toFixed(2)}`);
        }
        return bad;
      });
      expect(low).toEqual([]);
    });

    for (const [w, h] of [
      [1440, 900],
      [1100, 800],
    ] as const) {
      test(`boot screen screenshot ${colorScheme} ${w}x${h}`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await boot(page);
        const path = test.info().outputPath(`sidebar-${colorScheme}-${w}x${h}.png`);
        await page.screenshot({ path, animations: 'disabled', caret: 'hide' });
        await test.info().attach(`sidebar-${colorScheme}-${w}x${h}`, { path, contentType: 'image/png' });
      });
    }
  });
}
