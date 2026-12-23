const SHOP_CLAUDE = '0199a6b2-0000-7000-8000-000000000001';
const BILLING_CLAUDE = '0199a6b2-0000-7000-8000-000000000005';

export default async ({ page, shot, calls, expect }) => {
  const failed = [];
  const only = process.env.TOUR_ONLY?.split(',');
  let n = 0;
  const part = async (name, fn) => {
    if (only && !only.some((o) => name.startsWith(o))) return;
    try {
      await fn();
    } catch (e) {
      failed.push(`${name}: ${e.message.split('\n').slice(0, 3).join(' ').replace(/\x1b\[\d+m/g, '')}`);
      await shot(`FAIL-${name.replace(/\W+/g, '-')}`).catch(() => {});
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
    }
  };
  const snap = (name) => shot(`${String(++n).padStart(2, '0')}-${name}`);
  const T = (id) => page.getByTestId(id);
  const key = (k) => page.keyboard.press(k);
  const eventually = (fn) => expect.poll(fn).toBe(true);
  const home = async () => {
    await T('header-home').click();
    await expect(T('home-pane')).toBeVisible();
  };
  const menuItems = async () => (await page.getByRole('menuitem').allInnerTexts()).map((t) => t.split('\n')[0].trim());
  const closeMenu = () => key('Escape');
  const palette = async (query, item) => {
    await key('Meta+k');
    await expect(T('palette')).toBeVisible();
    await T('palette-input').fill(query);
    await page.getByTestId('palette-item').filter({ hasText: item }).first().click();
  };
  const openRow = async (id, fold = false) => {
    await home();
    if (fold) await T('home-fold').first().click();
    await T('home-listbox').locator(`[data-id="${id}"]`).click();
    await key('Enter');
    await expect(T('session-page')).toHaveAttribute('data-id', id);
  };
  const reveal = (suffix) =>
    page.evaluate((sid) => window.__kelta.actions.dispatch('session.reveal', { session_id: sid }), `0199a6b2-0000-7000-8000-0000000000${suffix}`);
  const workMenu = async (item) => {
    await palette('>Work menu', 'Work menu');
    await page.getByRole('menuitem', { name: item }).first().click();
  };
  const dialog = async (name, shotName) => {
    const d = page.getByRole('dialog', { name });
    await expect(d).toBeVisible();
    if (shotName) await snap(shotName);
    return d;
  };
  const dismiss = async () => {
    await key('Escape');
    await expect(page.locator('[role=dialog]:visible')).toHaveCount(0);
  };
  const shop = async () => {
    await T('header-home').click();
    await page.locator('[id="home-row-0199a6b2-0000-7000-8000-000000000001"]').click();
    await expect(T('workspace')).toBeVisible();
  };
  const tracker = await page.evaluate(() => window.__kelta.stores.settings.trackerViews);

  await part('frame', async () => {
    await shop();
    for (const id of ['app-header', 'header-home', 'header-find', 'header-new', 'header-settings-open', 'sidebar', 'sidebar-usage', 'view-header', 'view-header-info'])
      await expect(T(id)).toBeVisible();
    const hostsRun = (v) =>
      page.evaluate(
        ([id, hosts]) => {
          const mock = window.__keltaMock;
          const s = mock.state.sessions.find((x) => x.id === id);
          s.hosts_run = hosts;
          mock.emit({ type: 'session.updated', session: structuredClone(s) });
        },
        [SHOP_CLAUDE, v],
      );
    await hostsRun(false);
    await expect(T('sidebar-session').first()).toBeVisible();
    await snap('terminals');
    await page.locator(`[data-testid="sidebar-session"][data-id="${SHOP_CLAUDE}"]`).click({ button: 'right' });
    expect(await menuItems()).toEqual(expect.arrayContaining(['Close', 'Move to new window', 'Close project']));
    await snap('sidebar-row-menu');
    await closeMenu();
    await key('Meta+b');
    await expect(T('sidebar')).toBeHidden();
    await key('Meta+b');
    await expect(T('sidebar')).toBeVisible();
    await key('Control+Shift+Space');
    await expect(T('status-prefix')).toBeVisible();
    await key('Escape');
    await hostsRun(true);
  });

  await part('home', async () => {
    await page.evaluate((id) => {
      const mock = window.__keltaMock;
      const s = mock.state.sessions.find((x) => x.id === id);
      s.claude.question = { question: 'Which ledger is the source of truth?', options: ['Billing DB', 'Stripe', 'Both, reconciled nightly'], body_html: null };
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }, SHOP_CLAUDE);
    await home();
    for (const id of ['home-headline', 'decision-panel', 'home-lane', 'home-row', 'home-new-work-panel', 'home-project', 'key-footer'])
      await expect(T(id).first()).toBeVisible();
    await snap('home');
    await key('Space');
    await expect(T('decision-meta')).toContainText('of');
    await T('decision-next').click();
    await T('decision-prev').click();
    await expect(T('decision-preview').first()).toBeVisible();
    await page.evaluate((id) => {
      const mock = window.__keltaMock;
      const s = mock.state.sessions.find((x) => x.id === id);
      s.claude.question = null;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
    }, SHOP_CLAUDE);
  });

  await part('home-since', async () => {
    await page.evaluate(() => {
      const mock = window.__keltaMock;
      const at = new Date().toISOString();
      mock.state.workEvents.push(
        { seq: 1, work_item_id: '0199a6b2-0000-7000-8000-00000000a006', project_id: 'billing', title: '4590', at, status: { kind: 'merged', sha: null }, words: 'Merged' },
        { seq: 2, work_item_id: '0199a6b2-0000-7000-8000-00000000a002', project_id: 'billing', title: '4567', at, status: { kind: 'failed', phase: 'gate', reason: 'tests failed' }, words: 'Failed at gate: tests failed' },
      );
    });
    await shop();
    await home();
    await expect(T('home-since')).toBeVisible();
    await snap('home-since-you-looked');
  });

  await part('session-pages', async () => {
    await openRow(SHOP_CLAUDE);
    await expect(T('session-status')).toContainText('Working');
    await expect(T('session-left')).toHaveCount(0);
    await snap('session-plain-working');
    await key('Escape');
    await openRow('wf_r3a7b8c9d');
    await expect(T('run-centre')).toBeVisible();
    await expect(T('run-rail')).toBeVisible();
    await snap('session-run');
    await key('Escape');
    await openRow('wf_f6a7b8c9');
    await expect(T('failed-centre')).toBeVisible();
    await expect(T('failed-retry')).toBeVisible();
    await snap('session-run-failed');
    await key('Escape');
    await openRow('0199a6b2-0000-7000-8000-000000000008');
    await snap('session-review');
    await key('Escape');
  });

  await part('terminals', async () => {
    await shop();
    await expect(T('workspace')).toBeVisible();
    await T('pane-header').first().click({ button: 'right' });
    expect(await menuItems()).toEqual(
      expect.arrayContaining(['Split right', 'Split down', 'Zoom', 'Move to new window', 'Rename', 'Restart', 'Stop', 'Close']),
    );
    await snap('pane-menu');
    await closeMenu();
    await T('terminal-pane').first().click({ button: 'right' });
    expect(await menuItems()).toEqual(expect.arrayContaining(['Copy', 'Paste', 'Clear screen']));
    await snap('terminal-menu');
    await closeMenu();
    await T('terminal-pane').first().click();
    await key('Meta+f');
    await expect(T('terminal-search')).toBeVisible();
    await snap('terminal-search');
    await key('Escape');
    await key('Meta+d');
    await eventually(async () => (await T('pane').count()) === 3);
    await key('Meta+Shift+Enter');
    await snap('pane-zoomed');
    await key('Meta+Shift+Enter');
    await key('Meta+w');
    await expect(page.getByRole('dialog', { name: /Close/ })).toBeVisible();
    await snap('close-pane-dialog');
    for (const b of ['Cancel', 'Move to background', 'Kill process']) await expect(page.getByRole('button', { name: b })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await T('terminal-pane').first().click();
    await key('Meta+i');
    await expect(T('info-drawer')).toBeVisible();
    await snap('info-drawer');
    await key('Meta+i');
  });

  await part('exited-terminal', async () => {
    await page.evaluate(() => window.__kelta.actions.dispatch('session.reveal', { session_id: '0199a6b2-0000-7000-8000-000000000007' }));
    await expect(T('exit-banner')).toBeVisible();
    await snap('terminal-exited');
  });

  await part('work-menu', async () => {
    await shop();
    await T('terminal-pane').first().click();
    await palette('>Work menu', 'Work menu');
    await expect(page.getByRole('menuitem').first()).toBeVisible();
    await snap('work-menu');
    await closeMenu();
  });

  await part('work-dialogs', async () => {
    await reveal('05');
    await workMenu(/^Finish/);
    await dialog(/^Finish fix\/4567/, 'finish-dialog');
    await dismiss();
    await workMenu(/^Add next/);
    await dialog('Next step', 'next-step-prompt');
    await dismiss();
    await workMenu(/^Fix with Claude/);
    await dialog('Fix with Claude', 'fix-with-claude');
    await dismiss();
    await workMenu(/^Start another PR/);
    await dialog(/^Resume 4567/, 'resume-or-start-another');
    await dismiss();
    await reveal('12');
    await workMenu(/^Link to ticket/);
    await dialog('Link to ticket', 'link-to-ticket');
    await dismiss();
    await workMenu(/^Create ticket/);
    await dialog('Create ticket', 'create-ticket');
    await dismiss();
    await workMenu(/^Ship/);
    await dialog(/^Ship/, 'ship-dialog');
    await dismiss();
    await reveal('08');
    await workMenu(/^Merge when ready/);
    await dialog(/^Merge #12 when ready/, 'merge-when-ready');
    await dismiss();
  });

  await part('sheets-from-palette', async () => {
    await palette('>Add project', 'Add project');
    await dialog('New project', 'new-project');
    await dismiss();
    await palette('>Groom', 'Groom');
    await dialog(/^Groom/, 'groom');
    await dismiss();
    await palette('>Finish all', 'Finish all');
    await dialog('Finish all merged', 'finish-all-merged');
    await dismiss();
    await key('Meta+t');
    await dialog('New work');
    await dismiss();
  });

  await part('make-work', async () => {
    await page.evaluate(() => {
      const mock = window.__keltaMock;
      const s = mock.state.sessions.find((x) => x.id.endsWith('0012'));
      s.work_item_id = null;
      mock.emit({ type: 'session.updated', session: structuredClone(s) });
      const w = mock.state.work.find((x) => x.id.endsWith('a005'));
      w.session_ids = [];
      mock.emit({ type: 'work.updated', work: structuredClone(w) });
    });
    await reveal('12');
    await T('sidebar-session').filter({ hasText: 'retry spike' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Make this a work item/ }).click();
    await dialog('Make this a work item', 'make-work');
    await dismiss();
  });

  await part('settings', async () => {
    await key('Meta+,');
    await expect(T('settings-pane')).toBeVisible();
    const nav = (name) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: new RegExp(`^${name}`) });
    const pages = {
      General: ['updates', 'update-check'],
      Projects: ['project-list', 'project-row'],
      Claude: ['claude-permission-mode', 'claude-mcp', 'claude-hooks'],
      Terminal: ['terminal-preview', 'theme-picker'],
      Keys: ['bindings', 'keys-filter'],
      Notifications: ['notification-test'],
      Integrations: ['accounts-section', 'add-account'],
      Advanced: ['perf', 'health-count'],
      Sources: ['source-card', 'add-source'],
      Reviews: [],
      Tags: [],
    };
    const missing = [];
    for (const [name, ids] of Object.entries(pages)) {
      await nav(name).click();
      await page.waitForTimeout(300);
      for (const id of ids) if (!(await T(id).first().isVisible().catch(() => false))) missing.push(`${name}:${id}`);
      await snap(`settings-${name.toLowerCase()}`);
    }
    if (missing.length) throw new Error(`settings handles not visible: ${missing.join(', ')}`);
  });

  await part('settings-extras', async () => {
    const settingsOpen = async () => {
      if (!(await T('settings-pane').isVisible())) await key('Meta+,');
      await expect(T('settings-pane')).toBeVisible();
    };
    await settingsOpen();
    const nav = (name) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: new RegExp(`^${name}`) });
    await page.getByPlaceholder('Search settings').fill('theme');
    await expect(T('search-results')).toBeVisible();
    await snap('settings-search');
    await page.getByPlaceholder('Search settings').fill('changed');
    await expect(T('changed-settings')).toBeVisible();
    await snap('settings-changed-by-you');
    await page.getByPlaceholder('Search settings').fill('');
    await page.getByRole('button', { name: 'Edit settings file' }).click();
    await expect(T('edit-toml')).toBeVisible();
    await snap('settings-edit-toml');
    await page.getByRole('button', { name: 'Back to form' }).click();
    await nav('Keys').click();
    await page.getByRole('button', { name: 'Press keys' }).click();
    await expect(T('press-keys')).toBeVisible();
    await snap('settings-keys-press');
    await key('Escape');
    await settingsOpen();
    await nav('Integrations').click();
    await page.getByRole('button', { name: 'Add account' }).first().click();
    await expect(T('account-wizard')).toBeVisible();
    await snap('settings-add-account');
    await key('Escape');
    await settingsOpen();
    await nav('Integrations').click();
    await page.getByRole('button', { name: 'Add tool' }).click();
    await expect(T('add-tool')).toBeVisible();
    await snap('settings-add-tool');
    await nav('Tags').click();
    await page.getByRole('button', { name: 'New tag' }).click();
    await expect(T('tag-new')).toBeVisible();
    await snap('settings-new-tag');
  });

  await part('tools-and-diagnostics', async () => {
    await shop();
    await key('Meta+Alt+3');
    await expect(page.getByRole('button', { name: 'Open in browser' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Restart' })).toBeVisible();
    await snap('web-tool-pane');
    await palette('Open Sapling ISL for project', 'for project');
    await expect(T('palette')).toBeVisible();
    await snap('choose-a-project');
    await key('Escape');
    await T('header-home').click();
    await page.locator('[data-testid="home-row"][data-id="tab:shop:shop-t3"]').click();
    await expect(T('diagnostics-summary')).toBeVisible();
    await expect(T('app-info')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy report' })).toBeVisible();
    await page.getByRole('button', { name: 'Check again' }).click();
    await snap('diagnostics');
  });

  await part('integrations-dialogs', async () => {
    if (!(await T('settings-pane').isVisible())) await key('Meta+,');
    await expect(T('settings-pane')).toBeVisible();
    const nav = (name) => page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: new RegExp(`^${name}`) });
    await nav('Integrations').click();
    await page.getByRole('button', { name: 'Install plugin…' }).click();
    await dialog('Install plugin', 'install-plugin');
    await dismiss();
    await nav('Advanced').click();
    await page.getByRole('button', { name: 'Show performance overlay' }).click();
    await expect(T('perf-hud')).toBeVisible();
    await snap('performance-overlay');
    await page.getByRole('button', { name: 'Show performance overlay' }).click();
    await nav('Projects').click();
    await page.getByRole('button', { name: 'Override settings' }).first().click();
    await snap('project-override-menu');
    await menuItems().then((m) => expect(m.length).toBeGreaterThan(0));
    await page.getByRole('menuitem').first().click();
    await expect(T('layer-help')).toBeVisible();
    await snap('settings-project-layer');
    await T('layer-back').click();
    await page.getByRole('button', { name: 'Create project from folder' }).click();
    await dialog('New project', 'settings-new-project');
    await dismiss();
  });

  await part('queue', async () => {
    await key('Meta+Shift+0');
    await expect(T('inbox-pane')).toBeVisible();
    await expect(T('now-header')).toContainText('yours');
    await expect(T('filter-bar')).toBeVisible();
    await expect(T('now-brief')).toBeVisible();
    await snap('queue');
    await key('?');
    await expect(T('list-keys')).toBeVisible();
    await snap('queue-keys');
    await key('Escape');
    await key('/');
    await expect(T('filter-bar').locator('input')).toBeFocused();
    await key('Escape');
  });

  await part('tickets', async () => {
    await key('Meta+Shift+b');
    await expect(T('tickets-pane')).toBeVisible();
    for (const tab of ['Mine', 'Unassigned', 'Team']) await page.getByRole('tab', { name: new RegExp(`^${tab}`) }).click();
    await page.getByRole('tab', { name: /^Mine/ }).click();
    await page.getByText('Checkout: show tax breakdown').first().click();
    await expect(T('ticket-detail')).toBeVisible();
    await snap('tickets-list');
    await page.getByRole('button', { name: /All sources/ }).click();
    expect(await menuItems()).toEqual(expect.arrayContaining(['All sources', 'Add source…']));
    await snap('tickets-source-menu');
    await page.getByRole('menuitem', { name: 'Add source…' }).click();
    await dialog(/source/i, 'add-ticket-source');
    await dismiss();
    await page.getByRole('button', { name: /^View/ }).click();
    await dialog('View', 'tickets-view');
    await dismiss();
    await T('tickets-pane').focus();
    await key('c');
    await dialog(/^Comment on/, 'ticket-comment');
    await dismiss();
    await key('w');
    await dialog(/^Run workflow on/, 'ticket-run-workflow');
    await dismiss();
    await key('s');
    await dialog(/^Start work on/, 'ticket-start-work');
    await dismiss();
    await page.getByRole('button', { name: 'Move', exact: true }).click();
    await snap('ticket-move');
    await closeMenu();
    await page.getByRole('button', { name: 'More' }).click();
    await snap('ticket-more-menu');
    await closeMenu();
    await key('b');
    await key('Meta+Enter');
    await dialog(/^Start/, 'ticket-start-marked');
    await dismiss();
    await palette('>Open project board', 'Open project board');
    await expect(T('board')).toBeVisible();
    await snap('tickets-board');
  });

  await part('reviews', async () => {
    await key('Meta+Shift+r');
    await expect(T('reviews-pane')).toBeVisible();
    await expect(T('review-detail')).toBeVisible();
    await expect(T('review-status')).toBeVisible();
    await snap('reviews');
    await key('c');
    await dialog(/Comment/, 'review-comment');
    await dismiss();
  });

  await part('outside', async () => {
    await shop();
    await page.evaluate(() => window.__keltaMock.emit({ type: 'app.quit_requested', live: 2, busy: ['claude'] }));
    await expect(T('confirm-dialog')).toContainText('2 sessions are running');
    await expect(T('confirm-keep')).toHaveText('Keep sessions running');
    await expect(T('confirm-stop')).toBeVisible();
    await snap('quit-dialog');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(T('confirm-dialog')).toHaveCount(0);
    await page.evaluate(() => {
      const mock = window.__keltaMock;
      mock.emit({ type: 'account.status', account_id: 'jira-acme', status: 'needs_auth', detail: '401' });
      mock.state.update = { ...mock.state.update, state: { type: 'ready', version: '9.9.9' } };
      mock.emit({ type: 'settings.changed', layers: ['global'], paths: ['window'], requires_restart: ['window.decorations'] });
    });
    await expect(T('sidebar-restart')).toBeVisible();
    await snap('restart-needed');
    await page.evaluate(() => window.__kelta.actions.dispatch('settings.open', { section: 'health' }));
    await expect(T('health')).toBeVisible();
    await expect(T('health-problem').first()).toBeVisible();
    await snap('settings-health');
  });

  await part('new-work', async () => {
    await key('Meta+n');
    await expect(T('capture')).toBeVisible();
    await expect(page.locator('#capture-text')).toBeFocused();
    await snap('new-work-overlay');
    await key('Escape');
    await expect(T('capture')).toBeHidden();
    await T('header-new').click();
    await expect(T('capture')).toBeVisible();
    await key('Escape');
  });

  await part('palette', async () => {
    await key('Meta+k');
    await expect(T('palette')).toBeVisible();
    await snap('palette');
    await T('palette-input').fill('>');
    await expect(T('palette-item').first()).toBeVisible();
    await snap('palette-actions');
    await key('Escape');
    await T('header-find').click();
    await expect(T('palette')).toBeVisible();
    await key('Escape');
  });

  if (failed.length) throw new Error(`${failed.length} tour part(s) failed:\n  ${failed.join('\n  ')}`);
};
