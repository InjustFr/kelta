const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
export default async ({ page, shot, calls, expect }) => {
  await page.getByTestId('header-home').click();
  await page.locator(`[data-testid="home-row"][data-id="${SHOP_CLAUDE}"]`).click();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('session-page')).toBeFocused();
  await expect(page.getByTestId('session-status')).toContainText('Working');
  await shot('1-session');
  await expect(page.getByTestId('sidebar')).toBeVisible();
  await expect(page.locator('[data-testid="sidebar-session"][aria-current="page"]')).toHaveAttribute(
    'data-id',
    SHOP_CLAUDE,
  );
  await page
    .locator('[data-testid="sidebar-session"]:not([aria-current]):not([data-nested])')
    .filter({ hasNot: page.getByTestId('sidebar-session-kind') })
    .first()
    .click();
  await expect(page.getByTestId('session-page')).not.toHaveAttribute('data-id', SHOP_CLAUDE);
  await expect(page.getByTestId('session-page')).toBeFocused();
  await shot('1b-switched');
  await page.locator(`[data-testid="sidebar-session"][data-id="${SHOP_CLAUDE}"]`).click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SHOP_CLAUDE);
  for (const id of ['session-left', 'session-aside', 'session-reply'])
    await expect(page.getByTestId(id)).toHaveCount(0);
  await page.keyboard.press('t');
  await expect(page.getByTestId('session-page').locator('.xterm-helper-textarea').first()).toBeFocused();
  await page.keyboard.type('use the ledger');
  const sent = async () =>
    (await calls())
      .filter((c) => c.cmd === 'session_write' && c.args.id === SHOP_CLAUDE)
      .map((c) => String.fromCharCode(...Object.values(c.args.data)))
      .join('');
  await expect.poll(sent).toContain('use the ledger');
  const run = await page.evaluate((id) => {
    const mock = window.__keltaMock;
    const host = mock.state.sessions.find((s) => s.id === id);
    host.hosts_run = false;
    mock.emit({ type: 'session.updated', session: structuredClone(host) });
    window.__kelta.stores.layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.map((t) =>
        t.id === 'shop-t1' && t.root.type === 'split' ? { ...t, root: t.root.children[0] } : t,
      ),
    }));
    const launched = mock.state.workflowRuns.find((r) => r.status == null);
    launched.session_uuid = host.claude.session_uuid;
    return launched.run_id;
  }, SHOP_CLAUDE);
  const launched = page.locator(`[data-testid="session-run"][data-id="${run}"]`);
  await expect(launched).toBeVisible({ timeout: 10_000 });
  await shot('2-runs-column');
  await launched.click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', run);
  await shot('3-run-page');
  await page.locator(`[data-testid="sidebar-session"][data-id="${SHOP_CLAUDE}"]`).click();
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', SHOP_CLAUDE);
  await page.getByTestId('session-stop').click();
  await expect.poll(async () => (await calls()).filter((c) => c.cmd === 'session_stop').length).toBe(1);
  await shot('4-stopped');
  await page.getByTestId('session-back').click();
  await expect(page.getByTestId('home-pane')).toBeVisible();
};
