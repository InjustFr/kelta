import { expect, type Locator, type Page } from '@playwright/test';

export type Platform = 'linux' | 'macos';

export async function boot(
  page: Page,
  platform: Platform = 'linux',
  opts: { home?: boolean } = {},
): Promise<void> {
  await page.addInitScript((p) => {
    Object.defineProperty(Navigator.prototype, 'platform', {
      get: () => (p === 'linux' ? 'Linux x86_64' : 'MacIntel'),
    });
  }, platform);
  await page.goto('/');
  await page.waitForFunction(() => window.__kelta?.stores.projects.loaded === true);
  await page.getByTestId('home-pane').waitFor();
  if (opts.home) return;
  await openShopClaude(page);
}

export async function toShopPage(page: Page): Promise<void> {
  await page.getByTestId('header-home').click();
  await page.locator(`[id="home-row-${SESSIONS.shopClaude}"]`).click();
  await page.getByTestId('workspace').waitFor();
}

const PROJECT_NAMES: Record<string, string> = {
  shop: 'Shop',
  billing: 'Billing',
  'kelta-tools': 'Kelta tools',
  home: 'Home',
};

export async function gotoTab(page: Page, project: string, tab: string): Promise<void> {
  if ((await activeProject(page)) !== project || (await page.getByTestId('workspace').count()) === 0) {
    await dispatch(page, 'palette.open');
    await page.getByTestId('palette-input').fill(PROJECT_NAMES[project] ?? project);
    await page
      .getByTestId('palette-item')
      .filter({ has: page.locator('.label', { hasText: new RegExp(`^${PROJECT_NAMES[project]}$`) }) })
      .click();
  }
  await page.evaluate(
    ([p, t]) => window.__kelta!.stores.layout.update(p!, (l) => ({ ...l, active_tab: t! })),
    [project, tab],
  );
  await expect.poll(() => page.evaluate(() => window.__kelta!.stores.ui.page?.id ?? null)).not.toBeNull();
  if ((await page.locator('[data-testid="workspace"]:visible').count()) === 0)
    await dispatch(page, 'page.terminal');
  await page.locator('[data-testid="workspace"]:visible').waitFor();
}

export async function openShopClaude(page: Page): Promise<void> {
  await toShopPage(page);
  await waitForAttached(page, 2);
  await page.keyboard.press('t');
  await page.locator('[data-testid="pane"][data-focused="true"]').waitFor();
}

export async function soloClaude(page: Page): Promise<void> {
  await page.evaluate(() =>
    window.__kelta!.stores.layout.update('shop', (l) => ({
      ...l,
      tabs: l.tabs.map((t) =>
        t.id === 'shop-t1' && t.root.type === 'split' ? { ...t, root: t.root.children[0]! } : t,
      ),
    })),
  );
}

export async function withTracker(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__keltaMockSettings = { 'app.tracker_views': true };
  });
}

export async function cssColor(page: Page, value: string): Promise<string> {
  return page.evaluate((v) => {
    const d = document.body.appendChild(document.createElement('div'));
    d.style.backgroundColor = v;
    const out = getComputedStyle(d).backgroundColor;
    d.remove();
    return out;
  }, value);
}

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

export async function waitForAttached(page: Page, n: number): Promise<void> {
  const attached = page.locator('[data-testid="terminal-pane"][data-attached="true"]');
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
  shopShell: '0199a6b2-0000-7000-8000-000000000003',
  billingNvim: '0199a6b2-0000-7000-8000-000000000006',
  billingClaude: '0199a6b2-0000-7000-8000-000000000005',
  billingExited: '0199a6b2-0000-7000-8000-000000000007',
} as const;

export async function yourTurn(page: Page, id: string = SESSIONS.shopClaude): Promise<void> {
  await page.evaluate((sid) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === sid)!;
    Object.assign(s, { status: 'waiting_user', status_at_ms: Date.now() });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, id);
}

export async function linkPr(page: Page, id: string = SESSIONS.shopClaude): Promise<void> {
  await page.evaluate((sid) => {
    const mock = window.__keltaMock!;
    const item = mock.state.sessions.find((x) => x.id === sid)!.work_item_id;
    const w = mock.state.work.find((x) => x.id === item)!;
    w.pr_url = 'https://github.com/acme/shop-api/pull/100';
    mock.emit({ type: 'work.updated', work: structuredClone(w) });
  }, id);
}

export async function hostClaude(page: Page, id: string = SESSIONS.shopClaude): Promise<void> {
  await page.evaluate((sid) => {
    const mock = window.__keltaMock!;
    const s = mock.state.sessions.find((x) => x.id === sid)!;
    s.claude = { ...s.claude!, host: 'multiplexer' };
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
  }, id);
}

export async function unhost(page: Page): Promise<void> {
  await page.evaluate(
    (ids) => {
      const mock = window.__keltaMock!;
      for (const s of mock.state.sessions.filter((x) => ids.includes(x.id))) {
        s.hosts_run = false;
        mock.emit({ type: 'session.updated', session: structuredClone(s) });
      }
    },
    [SESSIONS.shopClaude, SESSIONS.billingClaude] as string[],
  );
}

export async function dispatch(page: Page, id: string, args?: Record<string, unknown>): Promise<void> {
  await page.evaluate(([i, a]) => window.__kelta!.actions.dispatch(i as string, a as never), [
    id,
    args,
  ] as const);
}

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
      if (![...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent!.trim().length > 1))
        continue;
      const cut =
        e.clientWidth > 1 &&
        e.scrollWidth > e.clientWidth + 1 &&
        getComputedStyle(e).textOverflow !== 'ellipsis';
      const dotted = getComputedStyle(e.parentElement!).textOverflow === 'ellipsis';
      if (cut || (!dotted && e.getBoundingClientRect().right > edge)) bad.push(e.outerHTML.slice(0, 120));
    }
    return bad;
  }, testid);
}

export async function selectRow(page: Page, row: Locator): Promise<void> {
  await page.getByTestId('home-listbox').focus();
  for (const key of ['j', 'k'])
    for (let i = 0; i < 60 && (await row.getAttribute('aria-selected')) !== 'true'; i++)
      await page.keyboard.press(key);
  await expect(row).toHaveAttribute('aria-selected', 'true');
}
