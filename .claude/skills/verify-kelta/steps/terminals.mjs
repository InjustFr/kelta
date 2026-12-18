const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
export default async ({ page, shot, calls, expect }) => {
  await page.getByTestId('header-home').click();
  await page.locator(`[id="home-row-${SHOP_CLAUDE}"]`).click();
  const panes = page.locator('[data-testid="terminal-pane"][data-attached="true"]');
  await expect(panes).toHaveCount(2);
  await expect(page.locator('[data-session-id="0199a6b2-0000-7000-8000-000000000001"] .xterm-rows')).toContainText('kelta mock session claude');
  await shot('1-before');
  await page.getByTestId('pane-header').first().click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Split down' }).click();
  await expect(page.getByTestId('pane')).toHaveCount(3);
  await shot('2-split');
  await page.getByTestId('header-home').click();
  await page.locator(`[id="home-row-${SHOP_CLAUDE}"]`).click();
  await expect(page.getByTestId('pane')).toHaveCount(3);
  await expect.poll(async () => (await calls()).filter((c) => c.cmd === 'layout_save').length).toBeGreaterThan(0);
};
