import { expect, test, type Page } from '@playwright/test';

import { activeProject, boot, cssColor, dispatch, SESSIONS, withTracker } from './helpers';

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

  const row = (page: Page, tab: string) =>
    page.locator(`[data-testid="sidebar-session"][data-tab-id="${tab}"]`).first();

  test('a column row opens the page of its tab', async ({ page }) => {
    await boot(page);
    const billing = row(page, 'billing-t1');
    await billing.click();
    await expect.poll(() => activeProject(page)).toBe('billing');
    await expect(billing).toHaveAttribute('aria-current', 'page');
    await expect(page.locator('[data-testid="workspace"][data-project-id="billing"]')).toBeVisible();
  });

  test('the ⌘3 chord clicks the third column row, from a page and from Home', async ({ page }) => {
    await boot(page);
    const third = page.getByTestId('sidebar-session').nth(2);
    const id = await third.getAttribute('data-id');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+3');
    await expect(third).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('header-home').click();
    await expect(page.getByTestId('sidebar')).toHaveCount(0);
    await page.keyboard.press('Control+Shift+3');
    await expect(page.locator(`[data-testid="sidebar-session"][data-id="${id}"]`)).toHaveAttribute(
      'aria-current',
      'page',
    );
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
    await expect.poll(async () => Math.abs((await width(page)) - 324)).toBeLessThanOrEqual(1);
    const dragged = await width(page);

    await edge.focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => width(page)).toBe(dragged - 16 - 64);
    await expect(edge).toHaveAttribute('aria-valuenow', String(dragged - 80));
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await expect.poll(() => width(page)).toBe(200);
    await page.keyboard.press('Shift+ArrowRight');

    await page.reload();
    await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
    await page.getByTestId('sidebar').waitFor();
    await page.keyboard.press('Shift+ArrowRight');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect(page.getByTestId('sidebar')).toHaveCount(0);

    await page.reload();
    await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
    await page.getByTestId('session-page').waitFor();
    await expect(page.getByTestId('sidebar')).toHaveCount(0);

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Control+Shift+B');
    await expect(page.getByTestId('sidebar')).toBeVisible();
  });

  test('Claude rows name their state in words', async ({ page }) => {
    await boot(page);
    const status = (tab: string) => row(page, tab).getByTestId('sidebar-session-status');
    await expect(status('shop-t1')).toHaveText('Working');
    await expect(status('billing-t1')).toHaveText('Needs you');
  });

  test('a ticket-backed work item reads one title on the column row, the page header and the Home row', async ({
    page,
  }) => {
    await boot(page);
    const title = 'SHOP-142 Rate-limit login attempts';
    await expect(page.getByTestId('view-header-title')).toContainText(title);
    await expect(row(page, 'shop-t1')).toHaveAttribute('aria-label', new RegExp(`^${title},`));
    await page.getByTestId('header-home').click();
    await expect(page.locator(`[data-testid="home-row"][data-id="${SESSIONS.shopClaude}"]`)).toContainText(
      title,
    );
  });

  test('Needs you is amber, Failed red, Working neither: mark and word (#766)', async ({ page }) => {
    await boot(page);
    const [needs, failed, muted] = await Promise.all(
      ['var(--k-sign-needs)', 'var(--k-sign-failed)', 'var(--k-sign-ink-2)'].map((v) => cssColor(page, v)),
    );
    const status = (tab: string) => row(page, tab).getByTestId('sidebar-session-status');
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

  test('shells, editors and tools are listed with their kind word; one sharing a tab with a listed Claude is not', async ({
    page,
  }) => {
    await boot(page);
    const kind = (tab: string) => row(page, tab).getByTestId('sidebar-session-kind');
    await expect(kind('shop-t2').first()).toBeVisible();
    await expect(kind('kt-t2')).toBeVisible();
    await expect(page.locator(`[data-testid="sidebar-session"][data-id="${SESSIONS.shopNvim}"]`)).toHaveCount(
      0,
    );
  });

  test('a tab no row leads to has one row: Diagnostics, and the tickets tab named after its view', async ({
    page,
  }) => {
    await boot(page);
    await expect(page.getByTestId('sidebar-session').filter({ hasText: 'Overview' })).toHaveCount(0);
    await expect(row(page, 'shop-t3')).toContainText('Diagnostics');
    await dispatch(page, 'tickets.overview');
    await expect(row(page, 'overview')).toContainText('Tickets and pull requests');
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
