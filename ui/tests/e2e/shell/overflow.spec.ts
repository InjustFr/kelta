import { measureLayout } from '../support/measure';
import { expect, test, type Page } from '../support/test';

import { boot, dispatch, withTracker } from './helpers';

const LONG = ' for every account of the billing service, Anticonstitutionnellement-long-identifiers included';
const SIZES = [
  { width: 640, height: 400 },
  { width: 700, height: 500 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
];

test.setTimeout(90_000);

async function open(page: Page, language: string): Promise<void> {
  await withTracker(page);
  await page.addInitScript(
    ([long, lang]) => {
      window.__keltaMockSettings = { ...window.__keltaMockSettings, 'app.language': lang };
      window.__keltaMockInit = (s) => {
        for (const x of s.sessions) if (x.title) x.title += long;
        for (const x of s.work) x.branch += '-with-a-very-long-branch-name-that-never-seems-to-end';
        for (const x of s.tickets) x.ticket.title += long;
        for (const x of s.reviews) x.review.title += long;
        s.projects.find((p) => p.id === 'billing')!.name = 'Billing and invoicing platform (legacy)';
      };
    },
    [LONG, language] as const,
  );
  await page.setViewportSize(SIZES[3]!);
  await boot(page, 'linux', { home: true });
}

async function expectNoFault(page: Page, screen: string): Promise<void> {
  for (const size of SIZES) {
    await page.setViewportSize(size);
    await expect
      .poll(() => page.evaluate(measureLayout), { message: `${screen} at ${size.width}x${size.height}` })
      .toEqual([]);
  }
}

for (const language of ['en', 'de', 'fr']) {
  test(`no text is cut, spilled or covered with long titles, ${language}`, async ({ page }) => {
    await open(page, language);
    await expectNoFault(page, 'Home');

    for (const view of ['inbox', 'tickets']) {
      await dispatch(page, `${view}.open`);
      await page.getByTestId(`${view}-pane`).locator('.row').first().waitFor();
      await expectNoFault(page, view);
    }

    await dispatch(page, 'overview.open');
    await page.getByTestId('home-row').filter({ hasText: '4567' }).first().click();
    await page.getByTestId('exit-banner').waitFor();
    await expectNoFault(page, 'session page');

    await dispatch(page, 'palette.open');
    await page.getByTestId('palette-item').first().waitFor();
    await expectNoFault(page, 'palette');
    await page.keyboard.press('Escape');

    await dispatch(page, 'settings.open');
    const sections = page.locator('nav [data-section]');
    await sections.first().waitFor();
    for (const section of await sections.all()) {
      await section.click();
      await expectNoFault(page, `Settings, ${await section.getAttribute('data-section')}`);
    }
  });
}

test('a toast in a narrow window covers no Home row, and no row runs past its edge (#988)', async ({
  page,
}) => {
  await open(page, 'en');
  await page.evaluate((text) => window.__kelta!.stores.toasts.info(text, { timeoutMs: 0 }), `Dropped${LONG}`);
  await page.getByTestId('toasts').getByText('Dropped').waitFor();
  await expectNoFault(page, 'Home with a toast');
  for (const size of SIZES.slice(0, 2)) {
    await page.setViewportSize(size);
    await expect
      .poll(async () => {
        const list = (await page.getByTestId('home-list').boundingBox())!;
        const toasts = (await page.getByTestId('toasts').boundingBox())!;
        return list.y + list.height <= toasts.y;
      }, `${size.width}x${size.height}`)
      .toBe(true);
  }
});
