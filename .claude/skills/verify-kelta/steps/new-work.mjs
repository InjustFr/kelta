// Feature: new-work. Run: verify run .claude/skills/verify-kelta/steps/new-work.mjs
export default async ({ page, shot, calls, expect }) => {
  await page.getByTestId('header-home').click();
  await page.keyboard.press('Meta+N');
  await expect(page.getByTestId('capture')).toBeVisible();
  await page.locator('#capture-project').selectOption('shop');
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
};
