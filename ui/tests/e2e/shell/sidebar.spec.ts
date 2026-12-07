// The sidebar (#573, DIRECTION §4): New, Overview, Workflows, the Tracker group with the setting, and one
// row per tab; ⌘B hides it. Also: Settings stays reachable and uncut at 1920×1080 and 640×400.
import { expect, test, type Locator, type Page } from '@playwright/test';

import { activeProject, boot, cssColor, dispatch, waitForAttached, withTracker } from './helpers';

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

  test('Overview opens the overview view, Workflows opens the board', async ({ page }) => {
    await boot(page);
    await page.getByTestId('sidebar-overview').click();
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'overview');
    await expect(page.getByTestId('overview-pane')).toBeVisible();
    await expect(page.getByTestId('sidebar-overview')).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('sidebar-workflows').click();
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'workflows');
    await expect(page.getByTestId('workflow-board')).toBeVisible();
  });

  test('New opens quick capture', async ({ page }) => {
    await boot(page);
    await page.getByTestId('sidebar-new').click();
    await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.overlay)).toBe('capture');
    await expect(page.getByTestId('capture')).toBeVisible();
  });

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
      expect(await rows.count()).toBeGreaterThan(12);
      for (const row of await rows.all()) expect((await box(row)).height).toBe(32);
    });

    test('rows are 2px apart, groups 12px, captions 24px below and New 8px above', async ({ page }) => {
      await boot(page);
      const sidebar = await box(page.getByTestId('sidebar'));
      const groups = page.getByTestId('sidebar-group');
      const tabs = groups.first().getByTestId('sidebar-tab');
      const [a, b] = [await box(tabs.nth(0)), await box(tabs.nth(1))];
      expect(b.y - (a.y + a.height)).toBe(2);

      const last = await box(groups.first().locator('li button').last());
      const next = await box(groups.nth(1).getByTestId('sidebar-project'));
      expect(next.y - (last.y + last.height)).toBe(12);

      const workflows = await box(page.getByTestId('sidebar-workflows'));
      const caption = await box(page.locator('.caption-text'));
      expect(caption.y - (workflows.y + workflows.height)).toBe(24);

      const nu = await box(page.getByTestId('sidebar-new'));
      const overview = await box(page.getByTestId('sidebar-overview'));
      expect(overview.y - (nu.y + nu.height)).toBe(8);
      expect(nu.x - sidebar.x).toBe(12);
    });

    test('a project with no rows keeps the 12px group gap', async ({ page }) => {
      await boot(page);
      const groups = page.getByTestId('sidebar-group');
      // The empty ul a tabless project renders: its rows are gone, the list stays.
      await groups
        .first()
        .locator('li')
        .evaluateAll((els) => els.forEach((e) => e.remove()));
      const caption = await box(groups.first().getByTestId('sidebar-project'));
      const next = await box(groups.nth(1).getByTestId('sidebar-project'));
      expect(next.y - (caption.y + caption.height)).toBe(12);
    });

    test('the Settings gear sits in the row icon column (#630)', async ({ page }) => {
      await boot(page);
      const left = (id: string) =>
        page
          .getByTestId(id)
          .locator('svg')
          .first()
          .evaluate((e) => e.getBoundingClientRect().left);
      expect(await left('sidebar-settings')).toBe(await left('sidebar-overview'));
    });

    test('a tab icon starts where its project name starts', async ({ page }) => {
      await boot(page);
      const group = page.getByTestId('sidebar-group').first();
      const left = (loc: Locator) => loc.evaluate((e) => e.getBoundingClientRect().left);
      const name = await left(group.getByTestId('sidebar-project').locator('.name'));
      const icon = await left(group.getByTestId('sidebar-tab').first().locator('svg').first());
      expect(Math.abs(icon - name)).toBeLessThanOrEqual(1);
    });
  });

  test('a project caption folds its rows', async ({ page }) => {
    await boot(page);
    const caption = page.locator('[data-testid="sidebar-project"][data-project-id="shop"]');
    const rows = page.locator('[data-testid="sidebar-tab"][data-project-id="shop"]');
    await expect(rows).toHaveCount(3);
    await caption.click();
    await expect(rows).toHaveCount(0);
    await expect(caption).toHaveAttribute('aria-expanded', 'false');
    await caption.click();
    await expect(rows).toHaveCount(3);
  });

  test('the Tracker group appears only with the setting on', async ({ page }) => {
    await boot(page);
    for (const id of ['inbox', 'tickets', 'reviews'])
      await expect(page.getByTestId(`sidebar-${id}`)).toHaveCount(0);
  });

  test('with app.tracker_views on, the Tracker group is shown and Queue opens its view', async ({ page }) => {
    await withTracker(page);
    await boot(page);
    for (const id of ['inbox', 'tickets', 'reviews'])
      await expect(page.getByTestId(`sidebar-${id}`)).toBeVisible();
    await page.getByTestId('sidebar-inbox').click();
    await expect(page.getByTestId('global-host')).toHaveAttribute('data-view', 'now');
  });

  test('icons: every entry shows its icon at 16px with its word; Claude rows name their state', async ({
    page,
  }) => {
    await withTracker(page);
    await boot(page);
    for (const id of ['new', 'overview', 'workflows', 'inbox', 'tickets', 'reviews']) {
      const entry = page.getByTestId(`sidebar-${id}`);
      const icon = entry.locator('svg.k-icon');
      expect(await icon.evaluate((e) => [e.clientWidth, e.clientHeight])).toEqual([16, 16]);
      expect(((await entry.textContent()) ?? '').trim().length).toBeGreaterThan(0);
    }
    const row = (tab: string) => page.locator(`[data-testid="sidebar-tab"][data-tab-id="${tab}"]`);
    await expect(row('shop-t1').getByRole('img', { name: 'Working' })).toBeVisible();
    await expect(row('billing-t1').getByRole('img', { name: 'Needs you' })).toBeVisible();
  });

  test('the controls on the boot screen: New, Overview, Workflows, Settings, tab rows and the captions that fold them', async ({
    page,
  }) => {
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
      'sidebar-new': 1,
      'sidebar-overview': 1,
      'sidebar-workflows': 1,
      'sidebar-settings': 1,
      'sidebar-project': 4,
      'sidebar-tab': 9,
    });
  });
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(`${colorScheme} theme`, () => {
    test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

    test('the sidebar is dark and its text meets 4.5:1', async ({ page }) => {
      await withTracker(page);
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
