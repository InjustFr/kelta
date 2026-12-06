// Tickets board on pipeline steps (#551) on the IPC mock: All projects, Group by Step, the board.
// Tickets of every project sit in their step lanes, and Shift+→ moves one to the next lane.
import { expect, test } from '@playwright/test';

import { boot, withTracker } from '../shell/helpers';

test.beforeEach(({ page }) => withTracker(page));

test('All projects on the default steps: Group by Step board, Shift+→ moves a card', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const ticket = mock.state.tickets.find((i) => i.ticket.ref.key === '4567')!.ticket.ref;
    mock.emit({
      type: 'ticket.step',
      step: {
        ticket,
        source_id: 'billing',
        step_id: 'pr',
        entered_at: new Date().toISOString(),
        by: 'manual',
      },
    });
  });
  await page.getByTestId('rail-tickets').click();
  await page.getByTestId('tickets-pane').press('3'); // Team: every ticket
  await page.getByRole('button', { name: /^View/ }).click();
  await page.getByLabel('Group (Shift+G)').selectOption('step');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: /Board/ }).click();

  const lane = (id: string) => page.locator(`[data-column="${id}"]`);
  await expect(lane('__not_started').locator('[data-key$=":SHOP-142"]')).toBeVisible();
  await expect(lane('pr').locator('[data-key$=":4567"]')).toBeVisible();

  await lane('__not_started').locator('[data-key$=":SHOP-142"]').click();
  await page.keyboard.press('Shift+ArrowRight');
  await expect(lane('implementing').locator('[data-key$=":SHOP-142"]')).toBeVisible();
});
