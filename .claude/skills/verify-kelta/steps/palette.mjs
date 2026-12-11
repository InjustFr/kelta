// Feature: find-work. Run: verify run .claude/skills/verify-kelta/steps/palette.mjs
export default async ({ page, shot, expect }) => {
  await page.keyboard.press('Meta+K');
  await page.getByTestId('palette').waitFor();
  await page.getByTestId('palette-input').fill('billing claude');
  const first = page.getByTestId('palette-item').first();
  await expect(first).toContainText('Billing');
  await expect(first).toContainText('Asks you');
  await shot('1-results');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('palette')).toHaveCount(0);
  await expect(page.getByTestId('session-page')).toHaveAttribute('data-id', '0199a6b2-0000-7000-8000-000000000005');
  await shot('2-session-page');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('home-pane')).toBeVisible();
};
