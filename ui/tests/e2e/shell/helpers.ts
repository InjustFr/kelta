// Helpers shared by the shell e2e specs (mock IPC, deterministic Linux platform).
import { expect, type Page } from '@playwright/test';

export type Platform = 'linux' | 'macos';

/** Opens the app on the mock IPC pretending to run on `platform` (chords, renderer default). */
export async function boot(page: Page, platform: Platform = 'linux'): Promise<void> {
  await page.addInitScript((p) => {
    Object.defineProperty(Navigator.prototype, 'platform', {
      get: () => (p === 'linux' ? 'Linux x86_64' : 'MacIntel'),
    });
  }, platform);
  await page.goto('/');
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  // A load, not an assertion: the lazy terminal chunk takes seconds on a loaded machine (#485).
  await page.getByTestId('workspace').waitFor();
  await waitForAttached(page, 2);
}

/** `app.tracker_views = true` in the mock settings of every load (Queue, Tickets, Pull requests shown). */
export async function withTracker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__keltaMockSettings = { 'app.tracker_views': true };
  });
}

/** What `value` (a colour, var() or color-mix) computes to as an rgb() string, as box-shadow and color report it. */
export async function cssColor(page: Page, value: string): Promise<string> {
  return page.evaluate((v) => {
    const d = document.body.appendChild(document.createElement('div'));
    d.style.backgroundColor = v;
    const out = getComputedStyle(d).backgroundColor;
    d.remove();
    return out;
  }, value);
}

/** WCAG contrast ratio of two CSS colours (any syntax the page computes, color-mix included). */
export function contrast(page: Page, a: string, b: string): Promise<number> {
  return page.evaluate(
    ([a, b]) => {
      const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
      const lum = (css: string): number => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = css;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
          const s = v / 255;
          return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
      };
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    },
    [a, b] as const,
  );
}

/** Waits until `n` terminal panes in the DOM are attached to their sessions. */
export async function waitForAttached(page: Page, n: number): Promise<void> {
  const attached = page.locator('[data-testid="terminal-pane"][data-attached="true"]');
  // A load, not an assertion: the lazy terminal chunk and xterm take seconds on a loaded machine (#485).
  if (n > 0) await attached.nth(n - 1).waitFor();
  await expect(attached).toHaveCount(n);
}

export interface MockCall {
  cmd: string;
  args: Record<string, unknown> | undefined;
}

export async function callLog(page: Page): Promise<MockCall[]> {
  return page.evaluate(() => window.__keltaMock!.calls.map((c) => ({ cmd: c.cmd, args: c.args as never })));
}

export async function callsOf(page: Page, cmd: string): Promise<MockCall[]> {
  return (await callLog(page)).filter((c) => c.cmd === cmd);
}

export async function activeProject(page: Page): Promise<string | null> {
  return page.evaluate(() => window.__kelta!.stores.projects.activeId);
}

export const SESSIONS = {
  shopClaude: '0199a6b2-0000-7000-8000-000000000001',
  shopNvim: '0199a6b2-0000-7000-8000-000000000002',
  billingNvim: '0199a6b2-0000-7000-8000-000000000006',
  billingClaude: '0199a6b2-0000-7000-8000-000000000005',
  billingExited: '0199a6b2-0000-7000-8000-000000000007',
} as const;

/** A Claude running in tmux: its page keeps the summary centre instead of the terminal in place (#915). */
export async function hostClaude(page: Page, id: string = SESSIONS.shopClaude): Promise<void> {
  await page.evaluate((sid) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === sid)!;
    s.claude = { ...s.claude!, host: 'multiplexer' };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, id);
}

export async function dispatch(page: Page, id: string, args?: Record<string, unknown>): Promise<void> {
  await page.evaluate(([i, a]) => window.__kelta!.actions.dispatch(i as string, a as never), [
    id,
    args,
  ] as const);
}

/** Custom window decorations in the mock's app_info: Kelta draws the title bar. */
export async function customChrome(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__keltaMockAppInfo = { decorations: 'custom' };
  });
}

export function clippedText(page: Page, testid: string): Promise<string[]> {
  return page.getByTestId(testid).evaluate((root, id) => {
    const doc = document.documentElement;
    const bad = doc.scrollWidth > doc.clientWidth ? ['document scrolls sideways'] : [];
    if (root.scrollWidth > root.clientWidth + 1) bad.push(`${id} scrolls sideways`);
    const edge = root.getBoundingClientRect().right + 1;
    for (const e of root.querySelectorAll<HTMLElement>('*')) {
      if (!e.checkVisibility() || e.closest('svg, .k-visually-hidden, [data-testid="diff-row"]')) continue;
      if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())) continue;
      const cut =
        e.clientWidth > 0 &&
        e.scrollWidth > e.clientWidth + 1 &&
        getComputedStyle(e).textOverflow !== 'ellipsis';
      if (cut || e.getBoundingClientRect().right > edge) bad.push(e.outerHTML.slice(0, 120));
    }
    return bad;
  }, testid);
}

export async function threeAttempts(page: Page): Promise<string> {
  await page.keyboard.press('Meta+N');
  await page.getByTestId('capture').getByText('Try 3 ways', { exact: true }).click();
  await page.locator('#capture-project').selectOption('shop');
  await page.locator('#capture-text').focus();
  await page.keyboard.type('Speed up search');
  await page.keyboard.press('Meta+Enter');
  await expect(page.getByTestId('capture-log-line')).toHaveCount(1);
  await page.keyboard.press('Escape');
  const group = await page.evaluate(() => {
    const mock = window.__keltaMock!;
    const tried = new Set(mock.state.work.filter((w) => w.attempt).map((w) => w.id));
    for (const s of mock.state.sessions.filter((x) => x.kind.type === 'claude')) {
      const mine = !!s.work_item_id && tried.has(s.work_item_id);
      Object.assign(s, { status: mine ? 'waiting_user' : 'working', attention: 'none', exit_code: null });
      if (s.claude) s.claude.question = null;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
    mock.state.workflowRuns = [];
    window.__kelta!.stores.workflowRuns.list = [];
    return mock.state.work.find((w) => w.attempt?.n === 1)!.id;
  });
  await page.getByTestId('header-home').click();
  await expect(page.getByTestId('home-listbox')).toBeFocused();
  return group;
}

export async function attemptStatus(
  page: Page,
  by: Record<number, 'working' | 'waiting_user' | 'needs_input'>,
): Promise<void> {
  await page.evaluate((by) => {
    const mock = window.__keltaMock!;
    for (const s of mock.state.sessions) {
      const n = mock.state.work.find((w) => w.id === s.work_item_id)?.attempt?.n;
      const status = n ? by[n] : undefined;
      if (!status) continue;
      Object.assign(s, { status, last_output_ms: Date.now() });
      if (s.claude) s.claude.activity = status === 'working' ? `Running benchmark ${n}` : null;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }
  }, by);
}
