import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { describe, expect, it } from 'vitest';

import { createMockTransport } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { settings, tickets, toasts } from '$lib/stores';

import { health, healthProblems, type HealthInput } from './lib/health.svelte';
import './actions';
import Health from './sections/Health.svelte';

const fine: HealthInput = {
  hooks: true,
  mcp: true,
  hooksOffer: true,
  mcpOffer: true,
  accounts: { gh: { status: 'ok', detail: null, since: 1 } },
  sources: [],
  restart: [],
  restartSince: null,
  update: null,
};

describe('healthProblems', () => {
  it('is empty when everything works', () => {
    expect(healthProblems(fine)).toEqual([]);
  });

  it('lists one row per problem kind with its fix', () => {
    const problems = healthProblems({
      ...fine,
      hooks: false,
      mcp: false,
      accounts: {
        jira: { status: 'needs_auth', detail: '401', since: 10 },
        gl: { status: 'offline', detail: null, since: 20 },
        busy: { status: 'rate_limited', detail: null, since: 30 },
      },
      sources: [
        { id: 'board', label: 'My board', error: 'boom', since: 40 },
        { id: 'all', label: 'Tickets', error: null, since: 50 },
      ],
      restart: ['window.decorations'],
      restartSince: 50,
      update: '9.9.9',
    });
    expect(problems.map((p) => [p.id, p.fix.label, p.fix.action, p.fix.args?.section ?? null])).toEqual([
      ['claude-hooks', 'Install hooks', 'claude.hooks_install', null],
      ['claude-mcp', 'Install MCP', 'claude.mcp_install', null],
      ['account:jira', 'Reconnect account', 'settings.open', 'accounts'],
      ['account:gl', 'Open account', 'settings.open', 'accounts'],
      ['source:board', 'Open source', 'settings.open', 'sources'],
      ['source:all', 'Open source', 'settings.open', 'sources'],
      ['restart', 'Restart', 'app.restart', null],
      ['update', 'Restart', 'app.restart', null],
    ]);
    const source = problems.find((p) => p.id === 'source:board')!;
    expect(source).toMatchObject({ what: 'boom', where: 'My board', since: 40 });
    expect(source.fix.args).toEqual({ section: 'sources', source_id: 'board' });
    expect(problems.find((p) => p.id === 'source:all')!.fix.args).toEqual({ section: 'sources' });
    expect(problems.find((p) => p.id === 'restart')!.what).toContain('window.decorations');
  });

  it('skips Claude Code when it is missing, not read yet or declined with Never', () => {
    expect(healthProblems({ ...fine, hooks: null, mcp: undefined })).toEqual([]);
    expect(healthProblems({ ...fine, hooks: false, mcp: false, hooksOffer: false, mcpOffer: false })).toEqual(
      [],
    );
  });
});

describe('Home, not the hidden Queue', () => {
  it('names Home in the hooks problem and the install toast', async () => {
    const [problem] = healthProblems({ ...fine, hooks: false });
    expect(problem!.what).toContain('Home');
    expect(problem!.what).not.toContain('Queue');
    render(Health);
    await fireEvent.click(await screen.findByRole('button', { name: 'Install hooks' }));
    await waitFor(() => expect(toasts.list.at(-1)?.toast.text).toContain('Home'));
    expect(toasts.list.at(-1)?.toast.text).not.toContain('Queue');
  });
});

describe('Health problems from the stores', () => {
  it('lists a failing ticket source only while app.tracker_views is on', async () => {
    for (const on of [false, true]) {
      const created = createMockTransport({ settings: { 'app.tracker_views': on } });
      setTransport(created.transport);
      await settings.load();
      tickets.lists = {
        k: { ...tickets.list({ kind: 'all' }), error: { message: 'offline' } as never, sourceId: null },
      };
      expect(health.problems.some((p) => p.id === 'source:all')).toBe(on);
    }
    tickets.lists = {};
  });
});

describe('Health section', () => {
  it("lists the mock's missing Claude installs, then says everything works once fixed", async () => {
    render(Health);
    await fireEvent.click(await screen.findByRole('button', { name: 'Install hooks' }));
    await fireEvent.click(await screen.findByRole('button', { name: 'Install MCP' }));
    expect(await screen.findByText('Everything works.')).toBeTruthy();
  });
});
