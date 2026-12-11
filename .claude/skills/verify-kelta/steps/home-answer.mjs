// Feature: home-decisions. Run: verify run .claude/skills/verify-kelta/steps/home-answer.mjs
const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
export default async ({ page, shot, calls, expect }) => {
  await page.evaluate((id) => {
    const mock = window.__keltaMock;
    const s = mock.state.sessions.find((x) => x.id === id);
    s.claude.question = { question: 'Which ledger is the source of truth?', options: ['Billing DB', 'Stripe', 'Both, reconciled nightly'], body_html: null };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, SHOP_CLAUDE);
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  const panel = page.getByTestId('decision-panel');
  for (let i = 0; i < 6 && (await panel.getAttribute('data-kind')) !== 'question'; i++) await page.keyboard.press('Space');
  await expect(panel).toHaveAttribute('data-kind', 'question');
  await expect(page.getByTestId('decision-question')).toHaveText('Which ledger is the source of truth?');
  await expect(page.getByTestId('decision-option')).toHaveCount(3);
  await shot('1-question');
  await page.waitForTimeout(400); // a digit within 300 ms of the panel changing is ignored on purpose
  await page.keyboard.press('2');
  await expect(page.getByTestId('toasts')).toContainText('Answered: Stripe');
  await expect(page.getByTestId('decision-question')).not.toHaveText('Which ledger is the source of truth?');
  await shot('2-answered');
  // The answer is held back while its Undo toast is up: dismissing the toast is what sends it.
  await page.evaluate(() => window.__kelta.stores.toasts.dismiss(window.__kelta.stores.toasts.undoId));
  const written = async () =>
    (await calls()).filter((c) => c.cmd === 'session_write' && c.args.id === SHOP_CLAUDE)
      .map((c) => String.fromCharCode(...Object.values(c.args.data)))
      .join('');
  await expect.poll(written).toContain('Stripe');
};
