export default async ({ page, shot, calls, expect }) => {
  await page.getByTestId('header-home').click();
  await page.keyboard.press('Meta+N');
  await expect(page.getByTestId('capture')).toBeVisible();
  await page.locator('#capture-project').selectOption('shop');
  await expect(page.getByTestId('capture-keys')).toContainText('File ticket and run kelta-ticket-pass');
  await page.locator('#capture-text').focus();
  await page.keyboard.type('Fix the login flake');
  await shot('1-typed');
  await page.keyboard.press('Meta+Enter');
  const line = page.getByTestId('capture-log-line');
  await expect(line).toHaveCount(1);
  await expect(line).toContainText('Started Claude in Shop');
  await shot('2-started');
  const sent = await calls();
  const plan = sent.find((c) => c.cmd === 'work_plan');
  expect(plan.args.source).toMatchObject({ kind: 'branch', task: 'Fix the login flake' });
  expect(sent.filter((c) => c.cmd === 'work_start')).toHaveLength(1);
  await page.locator('#capture-text').fill('Speed up search');
  await page.keyboard.press('Meta+Shift+Enter');
  await expect(page.getByTestId('capture-log-line')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await page.getByTestId('header-home').click();
  const row = page.getByTestId('home-row').filter({ hasText: 'Speed up search' });
  await expect(row.filter({ hasText: 'SHOP-' })).toHaveCount(1);
  await shot('3-ticket');
  await page.keyboard.press('Meta+N');
  await expect(page.getByTestId('capture-keys')).toContainText('Start and open');
  await page.locator('#capture-project').selectOption('shop');
  await page.locator('#capture-text').fill('Fix the flaky export');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Meta+N');
  await expect(page.locator('#capture-text')).toHaveValue('Fix the flaky export');
  await page.keyboard.press('Alt+Enter');
  await expect(page.getByTestId('capture')).toBeHidden();
  await expect(page.getByTestId('session-page')).toBeVisible();
  await shot('4-opened');
  const id = await page.getByTestId('session-page').getAttribute('data-id');
  await page.getByTestId('header-home').click();
  await expect(page.locator(`[data-testid="home-row"][data-id="${id}"]`)).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await shot('5-selected');
};
