// A Claude pane whose session needs you (#581): a strip above the terminal with the question and its answers.
// The terminal fits to the rows left; an answer writes to the session and the strip goes.
import { expect, test, type Page } from '@playwright/test';

import { boot, callsOf, dispatch, SESSIONS, withTracker } from './helpers';

test.beforeEach(({ page }) => withTracker(page));

const SID = SESSIONS.shopClaude;

// Status `working` plus a question is still Needs you; the options are only off over Claude's own prompt.
async function ask(page: Page): Promise<void> {
  await page.evaluate((id) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === id)!;
    s.claude!.question = {
      question: 'Which candidate?',
      options: ['Alpha', 'Beta', 'Gamma'],
      body_html: '<p>Three <strong>candidates</strong></p>',
    };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SID);
}

const writes = (page: Page) =>
  callsOf(page, 'session_write').then((calls) =>
    calls
      .filter((c) => c.args?.id === SID)
      .map((c) => String.fromCharCode(...Object.values(c.args?.data as Record<string, number>))),
  );

const pane = (page: Page) => page.locator(`[data-testid="terminal-pane"][data-session-id="${SID}"]`);
const strip = (page: Page) => pane(page).getByTestId('needs-strip');
const rows = (page: Page) => pane(page).locator('.xterm-rows > div').count();

async function open(page: Page): Promise<void> {
  await boot(page);
  await dispatch(page, 'session.reveal', { session_id: SID });
  await expect(pane(page)).toHaveAttribute('data-attached', 'true');
}

test('a question shows a strip above the terminal, which loses rows; an option answers it and the strip goes', async ({
  page,
}) => {
  await open(page);
  const before = await rows(page);
  const cellH = (await pane(page).locator('.xterm-screen').boundingBox())!.height / before;

  await ask(page);
  await expect(strip(page)).toContainText('Which candidate?');
  await expect(strip(page).getByTestId('claude-answer')).toBeVisible();
  await expect(strip(page).locator('use[href="#i-message-circle-question-mark"]')).toHaveCount(1);
  await expect(strip(page).getByRole('button', { name: 'Send', exact: true })).toBeVisible();
  // The xterm owns the digits: the options advertise none.
  await expect(strip(page).getByRole('button', { name: 'Beta' })).not.toContainText('2');

  await expect.poll(() => rows(page)).toBeLessThan(before);
  const box = (await strip(page).boundingBox())!;
  const screen = (await pane(page).locator('.xterm-screen').boundingBox())!;
  expect(screen.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
  expect(Math.abs(before - (await rows(page)) - box.height / cellH)).toBeLessThanOrEqual(1);
  await expect
    .poll(async () => {
      const last = (await callsOf(page, 'session_resize')).filter((c) => c.args?.id === SID).at(-1);
      return (last?.args as { rows: number } | undefined)?.rows;
    })
    .toBe(await rows(page));

  await strip(page).getByRole('button', { name: 'Beta' }).click();
  await expect.poll(() => writes(page)).toEqual(['\x1b[200~Beta\x1b[201~', '\r']);
  await expect(strip(page)).toHaveCount(0);
  await expect.poll(() => rows(page)).toBe(before);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test.describe(colorScheme, () => {
    test.use({ colorScheme, viewport: { width: 1280, height: 800 } });

    test(`strip screenshot ${colorScheme}`, async ({ page }) => {
      await open(page);
      await ask(page);
      await expect(strip(page)).toBeVisible();
      const path = test.info().outputPath(`needs-strip-${colorScheme}.png`);
      await pane(page).screenshot({ path, animations: 'disabled', caret: 'hide' });
      await test.info().attach(`needs-strip-${colorScheme}`, { path, contentType: 'image/png' });
    });
  });
}
