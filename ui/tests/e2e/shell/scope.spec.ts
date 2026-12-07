// One project scope for the global lists (#409): the per-project actions set it, `scope.clear` resets it (#574),
// Tickets, Reviews and Now follow it, keep it when switching view, and it survives a reload.
import { expect, test, type Page } from '@playwright/test';

import { boot, dispatch, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const host = (page: Page) => page.getByTestId('global-host');

test('no scope select on screen', async ({ page }) => {
  await boot(page);
  await page.getByTestId('sidebar-tickets').click();
  await expect(page.getByTestId('list-scope')).toHaveCount(0);
});

test('a set scope shows in the header and its button clears it', async ({ page }) => {
  await boot(page);
  await page.getByTestId('sidebar-tickets').click();
  await expect(page.getByTestId('scope-clear')).toHaveCount(0);
  await dispatch(page, 'tickets.open', { project_id: 'shop' });
  const clear = page.getByTestId('scope-clear');
  await expect(clear).toContainText('Show all projects');
  await clear.click();
  await expect(clear).toHaveCount(0);
  await expect(host(page).locator('[data-key="redmine-corp:4567"]')).toBeVisible();
});

test('Tickets: scoping to Shop leaves its tickets, and Reviews opens in that scope', async ({ page }) => {
  await boot(page);
  await page.getByTestId('sidebar-tickets').click();
  const shop = host(page).locator('[data-key="jira-acme:SHOP-142"]');
  const billing = host(page).locator('[data-key="redmine-corp:4567"]');
  await expect(shop).toBeVisible();
  await expect(billing).toBeVisible();

  await dispatch(page, 'tickets.open', { project_id: 'shop' });
  await expect(billing).toHaveCount(0);
  await expect(shop).toBeVisible();

  await page.getByTestId('sidebar-reviews').click();
  const pane = host(page).getByTestId('reviews-pane');
  await expect(pane.locator('[data-key="github-acme:acme/shop-api#311"]')).toBeVisible();
  await expect(pane.locator('[data-key="gitlab-corp:fin/billing/core#42"]')).toHaveCount(0);
  await page.reload();
  await expect(pane.locator('[data-key="gitlab-corp:fin/billing/core#42"]')).toHaveCount(0);
  await expect(pane.locator('[data-key="github-acme:acme/shop-api#311"]')).toBeVisible();
});

test('Reviews: scoping to Billing leaves its pull requests, scope.clear brings the rest back', async ({
  page,
}) => {
  await boot(page);
  await page.getByTestId('sidebar-reviews').click();
  const pane = host(page).getByTestId('reviews-pane');
  const shopPr = pane.locator('[data-key="github-acme:acme/shop-api#311"]');
  const billingPr = pane.locator('[data-key="gitlab-corp:fin/billing/core#42"]');
  await expect(shopPr).toBeVisible();
  await expect(billingPr).toBeVisible();

  await dispatch(page, 'reviews.open', { project_id: 'billing' });
  await expect(shopPr).toHaveCount(0);
  await expect(billingPr).toBeVisible();

  await dispatch(page, 'scope.clear');
  await expect(shopPr).toBeVisible();
});

test('Now: scoping to Billing hides Shop rows and the header counts follow', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1200 });
  await boot(page);
  await page.keyboard.press('Control+Alt+Shift+Digit0');
  const now = host(page).getByTestId('inbox-pane');
  const shopTicket = now.locator('[data-row="t:jira-acme:SHOP-151"]');
  await expect(shopTicket).toBeVisible();
  const header = now.getByTestId('now-header');
  const before = await header.textContent();

  await dispatch(page, 'tickets.open', { project_id: 'billing' });
  await page.keyboard.press('Control+Alt+Shift+Digit0');
  await expect(shopTicket).toHaveCount(0);
  await expect(header).not.toHaveText(before ?? '');
});
