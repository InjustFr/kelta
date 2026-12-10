// The mock must implement every command and its JSON fixtures must respect the generated types'
// enums and invariants (JSON imports are not type-checked literally).
import { describe, expect, it, vi } from 'vitest';

import type {
  CiState,
  ErrorCode,
  ReviewKind,
  SessionStatus,
  Settings,
  StatusCategory,
  WorkKind,
} from '$lib/gen';
import { allPanes, validateLayout } from '$lib/layout';
import { stateOfRun } from '$lib/state';

import { COMMAND_NAMES, call, eventsSubscribe } from './commands';
import { MOCK_FIXTURES, createMockTransport, danglingSessions } from './mock';
import { setTransport } from './transport';

const SESSION_STATUS: SessionStatus[] = [
  'starting',
  'running',
  'working',
  'needs_input',
  'waiting_user',
  'done',
  'error',
  'exited',
  'unknown',
];
const ATTENTION = ['none', 'activity', 'done', 'error', 'needs_input'];
const LIFECYCLE = ['dormant', 'live', 'exited'];
const KINDS = ['shell', 'claude', 'editor', 'tool', 'setup', 'custom'];
const CATEGORIES: StatusCategory[] = ['todo', 'in_progress', 'in_review', 'done', 'unknown'];
const CI: CiState[] = ['success', 'failure', 'pending', 'error', 'none'];
const REVIEW_KINDS: ReviewKind[] = ['review_requested', 'authored', 'team'];
const WORK_KINDS: WorkKind[] = ['ticket', 'review', 'branch'];
const PANE_KINDS = [
  'terminal',
  'web',
  'plugin_screen',
  'tickets',
  'ticket_detail',
  'reviews',
  'review_detail',
  'inbox',
  'work_item',
  'settings',
  'diagnostics',
  'overview',
  'empty',
];

describe('mock fixtures', () => {
  it('has 3 projects + Home, 12 sessions, tickets for every provider, reviews and work items', () => {
    expect(MOCK_FIXTURES.projects.filter((p) => !p.builtin)).toHaveLength(3);
    expect(MOCK_FIXTURES.projects.filter((p) => p.builtin)).toHaveLength(1);
    expect(MOCK_FIXTURES.sessions).toHaveLength(12);
    const accounts = new Set(MOCK_FIXTURES.tickets.map((t) => t.ticket.ref.account));
    expect([...accounts].sort()).toEqual(['github-oss', 'gitlab-corp', 'jira-acme', 'redmine-corp']);
    expect(MOCK_FIXTURES.reviews.length).toBeGreaterThanOrEqual(5);
    expect(MOCK_FIXTURES.reviews.some((r) => r.project_ids.length === 0)).toBe(true);
    expect(MOCK_FIXTURES.work.length).toBeGreaterThanOrEqual(3);
  });

  it('projects are well-formed', () => {
    const ids = new Set<string>();
    for (const p of MOCK_FIXTURES.projects) {
      expect(p.id).toMatch(/^[a-z0-9-]{1,40}$/);
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(ATTENTION).toContain(p.attention.level);
      for (const r of p.repos) expect(typeof r.path).toBe('string');
      if (p.tracker) {
        expect(p.tracker.views.length).toBeGreaterThan(0);
        for (const v of p.tracker.views) expect(Object.keys(v)).toHaveLength(19);
      }
    }
    expect(MOCK_FIXTURES.projects.filter((p) => p.active)).toHaveLength(1);
  });

  it('sessions use valid enums and reference known projects', () => {
    const projects = new Set(MOCK_FIXTURES.projects.map((p) => p.id));
    for (const s of MOCK_FIXTURES.sessions) {
      expect(SESSION_STATUS).toContain(s.status);
      expect(ATTENTION).toContain(s.attention);
      expect(LIFECYCLE).toContain(s.lifecycle);
      expect(KINDS).toContain(s.kind.type);
      expect(projects.has(s.project_id)).toBe(true);
      expect(Object.keys(s)).toHaveLength(20);
    }
  });

  it('layouts are valid and only show existing sessions', () => {
    for (const [id, layout] of Object.entries(MOCK_FIXTURES.layouts)) {
      expect(layout.project_id).toBe(id);
      expect(validateLayout(layout)).toEqual([]);
      for (const tab of layout.tabs)
        for (const p of allPanes(tab.root)) expect(PANE_KINDS).toContain(p.content.kind);
    }
    expect(danglingSessions(MOCK_FIXTURES)).toEqual([]);
  });

  it('tickets, reviews and work items use valid enums', () => {
    for (const t of MOCK_FIXTURES.tickets) expect(CATEGORIES).toContain(t.ticket.status.category);
    for (const r of MOCK_FIXTURES.reviews) {
      expect(CI).toContain(r.review.ci);
      expect(REVIEW_KINDS).toContain(r.review.kind);
      expect(r.review.head_sha).toHaveLength(40);
    }
    for (const w of MOCK_FIXTURES.work) {
      expect(WORK_KINDS).toContain(w.kind);
      expect(w.steps.length).toBe(12);
    }
  });
});

describe('mock ticket workbench fixtures', () => {
  const byKey = (key: string) => MOCK_FIXTURES.tickets.find((t) => t.ticket.ref.key === key)!;

  it('link PRs: several on one ticket, every CI state, merged work item PRs', () => {
    expect(byKey('SHOP-142').prs.map((p) => p.ci)).toEqual(['success', 'failure']);
    expect(byKey('SHOP-120').prs.map((p) => [p.number, p.state, p.source])).toEqual([
      [88, 'merged', 'work_item'],
      [305, 'open', 'key_match'],
    ]);
    const all = MOCK_FIXTURES.tickets.flatMap((t) => t.prs);
    for (const p of all) expect(CI).toContain(p.ci);
    expect(new Set(all.map((p) => p.ci))).toEqual(new Set(['success', 'failure', 'pending', 'none']));
  });

  it('spread priority, sprint, age, estimate, due and caps', () => {
    const ts = MOCK_FIXTURES.tickets.map((t) => t.ticket);
    expect(new Set(ts.map((t) => t.priority_rank))).toEqual(new Set([0, 1, 2, 3, null]));
    expect(new Set(ts.map((t) => t.sprint?.active ?? null))).toEqual(new Set([true, false, null]));
    const days = (t: (typeof ts)[number]) =>
      Math.round((Date.parse('2026-10-10T12:00:00Z') - Date.parse(t.status_since!)) / 86_400_000);
    expect(new Set(ts.filter((t) => t.status.category !== 'done').map(days))).toEqual(
      new Set([3, 10, 12, 16, 25, 51]),
    );
    expect(ts.some((t) => t.estimate) && ts.some((t) => t.due)).toBe(true);
    const ro = MOCK_FIXTURES.tickets.filter((t) => !t.caps.assign && !t.caps.comment);
    expect(new Set(ro.map((t) => t.ticket.ref.account))).toEqual(new Set(['gitlab-corp']));
  });
});

describe('mock transport', () => {
  it('implements every command (no Unsupported for well-formed calls)', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const s = controls.state;
    const ticket = s.tickets[0]!.ticket.ref;
    const review = s.reviews[0]!.review;
    const session = s.sessions[0]!;
    const work = s.work[0]!;
    const run = s.workflowRuns[0]!;
    const withPr = s.work[2]!; // PR open, Claude idle with hook status
    const queued = { ...structuredClone(work), id: 'queued-1', state: { kind: 'queued' as const, pos: 0 } };
    s.work.push(queued);
    const ctx = {
      repo_id: null,
      cwd: null,
      session_id: null,
      work_item_id: null,
      ticket: null,
      review: null,
      extra: {},
    };
    const args: Record<string, Record<string, unknown>> = {
      app_ready: { t_ms: 1 },
      bench_mark: { key: 'k', value: 1 },
      open_external: { url: 'https://example.com' },
      clipboard_read: { kind: 'clipboard' },
      clipboard_write: { kind: 'primary', text: 'x' },
      settings_layer_get: { layer: 'global' },
      settings_set: { layer: 'global', path: 'app.theme', value: 'dark' },
      settings_reset: { layer: 'global', path: 'app.theme' },
      settings_validate: { layer: 'global', text: 'a = 1' },
      settings_write_raw: { layer: 'global', text: 'a = 1' },
      settings_open_file: { layer: 'global' },
      template_preview: { path: 'worktree.branch_template', template: '{type}/{key}-{slug}' },
      repo_trust: { project_id: 'shop', repo_id: 'api', trust: true },
      secret_set: { secret_ref: 'keyring:x', value: 'v' },
      secret_delete: { secret_ref: 'keyring:x' },
      secret_unlock: { passphrase: 'p', create: false },
      oauth_device_start: { kind: 'github', base_url: 'https://api.github.com', secret_ref: 'keyring:x' },
      oauth_device_finish: { user_code: 'WDJB-MJHT' },
      oauth_device_cancel: { user_code: 'WDJB-MJHT' },
      account_test: { account_id: 'jira-acme' },
      project_detect: { path: '/Users/ada/code/new-thing' },
      project_update: {
        id: 'shop',
        patch: {
          name: 'Shop!',
          color: null,
          icon: null,
          default_template: null,
          repos: null,
          tracker: null,
          remove_tracker: false,
        },
      },
      project_open: { id: 'shop' },
      project_close: { id: 'kelta-tools', kill_sessions: false },
      project_activate: { id: 'billing' },
      project_reorder: { ids: ['billing', 'shop'] },
      layout_get: { project_id: 'shop' },
      session_spawn: {
        req: {
          project_id: 'home',
          kind: { type: 'shell' },
          name: null,
          program: null,
          args: [],
          cwd: null,
          env: {},
          cols: 80,
          rows: 24,
          work_item_id: null,
          restore: { kind: 'none' },
          close_on_exit: 'never',
          template_id: null,
        },
      },
      session_spawn_template: { project_id: 'home', template_id: 'claude+editor', ctx, placement: 'new_tab' },
      session_detach: { id: session.id, generation: 1 },
      session_resize: { id: session.id, cols: 100, rows: 30 },
      session_ack: { id: session.id, generation: 1, bytes: 10 },
      session_restart: { id: session.id },
      session_stop: { id: session.id },
      session_rename: { id: session.id, name: 'n' },
      session_mark_seen: { id: session.id },
      session_link: { id: session.id, work_item_id: work.id },
      session_text_tail: { id: session.id, max_lines: 3 },
      session_history_search: { project_id: session.project_id, query: 'error', limit: 10 },
      claude_runs_list: { id: session.id },
      claude_run_tail: { id: session.id, run_id: 'wf_1', agent_id: 'a1' },
      workflow_run_detail: { session_uuid: run.session_uuid, run_id: run.run_id },
      terminal_set_palette: { palette: { foreground: '#fff', background: '#000', cursor: '#fff', ansi: [] } },
      tracker_list: { scope: { kind: 'all' }, refresh: false },
      tracker_get: { ticket },
      tracker_columns: { source_id: 'shop' },
      tracker_fields: { source_id: 'shop' },
      tracker_transitions: { ticket },
      tracker_transition: { ticket, transition_id: 'to-in_review' },
      tracker_move: { ticket, column_id: 'done' },
      tracker_comment: { ticket, markdown: 'hi' },
      tracker_append_body: { ticket, markdown: 'hi' },
      tracker_create: { project_id: 'shop', title: 'Add dark mode', body_md: '' },
      tracker_assign: { ticket, assignee: { kind: 'me' } },
      tracker_assignable_users: { ticket, query: 'gra' },
      tracker_priorities: { ticket },
      tracker_set_priority: { ticket, priority: 'Low' },
      tracker_set_blocked: { ticket, blocked: true },
      tracker_refine: { ticket, project_id: null },
      workflows_list: { ticket },
      workflows_in: { project_id: 'shop' },
      workflow_run: { ticket: s.tickets[1]!.ticket.ref, workflow: 'kelta-ticket-pass' },
      workflow_run_on: { project_id: 'shop', workflow: 'daily', review: null },
      tracker_search: { scope: { kind: 'all' }, text: 'rate' },
      tracker_sources: { account_id: 'jira-acme', query: '' },
      next_up_put: { item: { project_id: 'shop', ticket, rank: 1, snoozed_until: null } },
      next_up_remove: { ticket },
      ticket_seen: { tickets: [ticket] },
      tags_set: { tags: { tags: [{ name: 'retest', color: null }], tickets: {}, prs: {} } },
      review_list: { scope: { kind: 'all' }, kind: 'authored', refresh: false },
      review_get: { review: review.ref },
      review_approve: { review: review.ref, head_sha: review.head_sha },
      review_comment: { review: review.ref, body: 'lgtm' },
      review_request_changes: { review: review.ref, body: 'nope' },
      review_nudge: { review: review.ref, who: ['anna'], comment: null },
      review_set_draft: { review: review.ref, draft: false },
      work_plan: { project_id: 'shop', source: { kind: 'ticket', ticket: s.tickets[1]!.ticket.ref } },
      work_list: {},
      work_resume: { id: work.id },
      work_retry_step: { id: work.id, step: 'persist' },
      work_create_pr: { id: work.id, draft: { title: null, body: null, draft: null } },
      work_status: { id: work.id },
      work_pr_draft: { id: work.id },
      work_finish_merged: { ids: [] },
      work_feedback: { id: withPr.id },
      work_rerequest_review: { id: withPr.id },
      work_rebase: { id: withPr.id, op: { kind: 'start', onto: 'base', no_fetch: false } },
      work_push: { id: withPr.id, force: false },
      work_send: { id: withPr.id, prompt: 'Fix {file}', files: [], threads: ['t1'] },
      work_resolve_sent_threads: { id: withPr.id },
      work_status_all: {},
      work_diff: { id: work.id },
      work_delta_files: { id: work.id },
      work_diff_text: { id: work.id },
      work_mark_reviewed: { id: work.id },
      work_set_note: { id: work.id, note: 'next: tests' },
      work_left: { id: work.id },
      work_since: {},
      work_since_mark: { seq: 0 },
      work_seen: { id: work.id },
      work_park: { id: work.id },
      work_queue_front: { id: queued.id },
      work_start_claude: { id: work.id },
      work_start_now: { id: queued.id },
      work_notes: { id: work.id },
      work_notes_send: { id: work.id },
      work_note_resolve: { id: work.id, note: 1 },
      work_arm_merge: { id: withPr.id, method: 'squash', deploy: true },
      work_disarm_merge: { id: withPr.id },
      editor_open: { target: { kind: 'session', id: session.id }, path: '/x', line: 3 },
      editor_send_selection: { editor_session: s.sessions[1]!.id, claude_session: session.id },
      editor_quickfix: { target: { kind: 'session', id: session.id }, files: ['src/a.rs'] },
      fs_exists: { paths: ['/x', 'y'] },
      tool_list: { project_id: 'shop' },
      tool_check: { tool_id: 'sl-web' },
      tool_open: { project_id: 'shop', tool_id: 'lazygit', ctx, placement: 'split_right' },
      tool_close: { instance_id: 'x' },
      plugin_inspect: { source: '/tmp/plugin' },
      plugin_install: { source: '/tmp/plugin', sha256: 'x', grant: [] },
      plugin_enable: { id: s.plugins[0]!.id, enabled: false },
      plugin_grant: { id: s.plugins[0]!.id, permissions: ['projects.read'] },
      plugin_screen_open: { plugin_id: s.plugins[0]!.id, screen_id: 'main', params: null },
      command_run: { command_id: 'x', ctx },
      trigger_list: {},
      trigger_test: { trigger_id: 't', payload: {} },
      trigger_log: { limit: 5 },
      // last: destructive ones
      work_finish: {
        id: work.id,
        opts: { remove_worktree: true, delete_branch: false, force: true, transition_to: null },
      },
      session_kill: { id: s.sessions[2]!.id, force: false },
      project_remove: { id: 'kelta-tools', kill_sessions: true },
      plugin_uninstall: { id: 'nope' },
    };
    const special = new Set([
      'events_subscribe',
      'session_attach',
      'session_write',
      'work_start',
      'work_attempts_start',
      'work_attempts',
      'work_attempt_keep',
      'work_attempts_undo',
      'work_attempts_commit',
      'session_claim',
      'work_link',
      'work_create_ticket',
      'layout_save',
      'project_create',
      'plugin_call',
      'plugin_screen_close',
    ]);
    const order = [...COMMAND_NAMES.filter((c) => !(c in args) && !special.has(c)), ...Object.keys(args)];
    for (const cmd of order) {
      await call(cmd as never, (args[cmd] ?? {}) as never).catch(
        (e: { code: ErrorCode; message: string }) => {
          throw new Error(`${cmd}: ${e.code} ${e.message}`);
        },
      );
    }
    await eventsSubscribe(() => {});
    const plan = await call('work_plan', {
      project_id: 'shop',
      source: { kind: 'branch', name: 'spike', task: null, repo: null },
    });
    const started = await call('work_start', { plan });
    expect(started.session_ids.length).toBeGreaterThan(0);
    const plain = await call('session_spawn', {
      req: { ...(args.session_spawn!.req as object), project_id: 'shop', kind: { type: 'claude' } } as never,
    });
    const made = await call('session_claim', { id: plain.id, ticket: null, worktree: plain.cwd });
    expect(made).toMatchObject({ kind: 'branch', session_ids: [plain.id], run: null });
    await expect(
      call('session_claim', { id: plain.id, ticket: null, worktree: plain.cwd }),
    ).rejects.toMatchObject({
      code: 'conflict',
    });
    // Scratch item: wip/ branch from the task, title, no adoption, then linked to a ticket.
    const task = { kind: 'branch' as const, name: '', task: 'Speed up search\nKeep ranking', repo: null };
    const scratch = await call('work_plan', { project_id: 'shop', source: task });
    expect(scratch.branch).toBe('wip/speed-up-search');
    expect(scratch.claude.prompt).toBe('Speed up search\nKeep ranking');
    const wip = await call('work_start', { plan: scratch });
    expect(wip.title).toBe('Speed up search');
    await expect(call('work_plan', { project_id: 'shop', source: task })).rejects.toMatchObject({
      code: 'conflict',
    });
    const linked = await call('work_link', {
      id: wip.id,
      ticket: { account: 'jira-acme', key: 'SHOP-142', id: '10142' },
      apply_side_effects: true,
    });
    expect(linked).toMatchObject({ kind: 'ticket', branch: 'wip/speed-up-search' });
    const other = await call('work_start', {
      plan: await call('work_plan', { project_id: 'shop', source: { ...task, task: 'Cache tickets' } }),
    });
    const created = await call('work_create_ticket', {
      id: other.id,
      view_id: s.projects.find((p) => p.id === 'shop')!.tracker!.views[0]!.id,
      title: 'Cache tickets',
      body_md: 'Cache tickets',
      apply_side_effects: false,
    });
    expect(created.kind).toBe('ticket');
    await expect(call('tracker_get', { ticket: created.ticket! })).resolves.toMatchObject({
      ticket: { title: 'Cache tickets' },
    });
    const layout = await call('layout_get', { project_id: 'shop' });
    await expect(call('layout_save', { layout })).resolves.toEqual({ rev: layout.rev + 1 });
    await expect(call('layout_save', { layout })).rejects.toMatchObject({ code: 'conflict' });
    const draft = await call('project_detect', { path: '/x/new-proj' });
    await expect(call('project_create', { draft })).resolves.toMatchObject({ id: 'new-proj' });
    const screen = await call('plugin_screen_open', {
      plugin_id: s.plugins[0]!.id,
      screen_id: 'main',
      params: null,
    });
    await expect(
      call('plugin_call', { instance_id: screen.instance_id, method: 'app.info', params: null }),
    ).resolves.toBeTruthy();
    await expect(call('plugin_screen_close', { instance_id: screen.instance_id })).resolves.toBeNull();
  });

  it('plugin_call without permission is PermissionDenied', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const plugin = controls.state.plugins[0]!;
    plugin.granted = [];
    const screen = await call('plugin_screen_open', {
      plugin_id: plugin.id,
      screen_id: 'main',
      params: null,
    });
    await expect(
      call('plugin_call', { instance_id: screen.instance_id, method: 'projects.list', params: null }),
    ).rejects.toMatchObject({
      code: 'permission_denied',
    });
  });

  it('transitions use native names per tracker, and one is refused', async () => {
    const { transport } = createMockTransport();
    setTransport(transport);
    const names = async (ticket: { account: string; key: string; id: string }) =>
      (await call('tracker_transitions', { ticket })).map((t) => t.name);
    const redmine = { account: 'redmine-corp', key: '4567', id: '4567' };
    expect(await names(redmine)).toEqual(['New', 'Resolved']);
    expect(await names({ account: 'jira-acme', key: 'SHOP-142', id: '10142' })).toContain('Blocked');
    await expect(
      call('tracker_transition', { ticket: redmine, transition_id: 'to-done' }),
    ).rejects.toMatchObject({
      code: 'conflict',
    });
  });

  it('tracker_transition requiring fields returns NeedsFields with detail.fields', async () => {
    const { transport } = createMockTransport();
    setTransport(transport);
    const ticket = { account: 'jira-acme', key: 'SHOP-151', id: '10151' };
    await expect(call('tracker_transition', { ticket, transition_id: 'to-done' })).rejects.toMatchObject({
      code: 'needs_fields',
      detail: { fields: [{ id: 'resolution', name: 'Resolution', required: true }] },
    });
  });

  it('tracker_list filters by who against the mock user', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const keys = async (who?: 'mine' | 'unassigned' | 'anyone') =>
      (await call('tracker_list', { scope: { kind: 'project', id: 'shop' }, refresh: false, who })).items.map(
        (i) => i.ticket.ref.key,
      );
    const anyone = await keys('anyone');
    expect(await keys()).toEqual(anyone);
    expect(await keys('unassigned')).toEqual(['SHOP-155']);
    expect(await keys('mine')).not.toContain('SHOP-155');
    expect(await keys('mine')).not.toContain('SHOP-120'); // Bob's
    expect(anyone).toEqual(expect.arrayContaining(['SHOP-120', 'SHOP-155']));
    // the view's own who applies when the call passes none; items name their view
    const sources = (controls.state.settings.value as unknown as Settings).sources;
    sources.find((s) => s.id === 'shop')!.tracker.views[0]!.who = 'unassigned';
    expect(await keys()).toEqual(['SHOP-155']);
    const billing = await call('tracker_list', { scope: { kind: 'project', id: 'billing' }, refresh: false });
    expect(billing.items.map((i) => i.view_ids)).toEqual([['mine'], ['mine'], ['mine'], ['mine']]);
    expect(billing.items.map((i) => i.ticket.ref.key)).toContain('4602'); // done kept when view_id is null
  });

  it('tracker_get carries the PRs; caps gate assign and comment; ages follow the clock', async () => {
    const { transport } = createMockTransport();
    setTransport(transport);
    const shop = { account: 'jira-acme', key: 'SHOP-142', id: '10142' };
    expect((await call('tracker_get', { ticket: shop })).prs.map((p) => p.number)).toEqual([309, 98]);
    const infra = { account: 'gitlab-corp', key: '#88', id: '88' };
    await expect(call('tracker_assign', { ticket: infra, assignee: { kind: 'me' } })).rejects.toMatchObject({
      code: 'unsupported',
    });
    await expect(call('tracker_comment', { ticket: infra, markdown: 'x' })).rejects.toMatchObject({
      code: 'unsupported',
    });
    const page = await call('tracker_list', { scope: { kind: 'project', id: 'shop' }, refresh: false });
    const since = page.items.find((i) => i.ticket.ref.key === 'SHOP-142')!.ticket.status_since!;
    expect(Math.round((Date.now() - Date.parse(since)) / 86_400_000)).toBe(3);
    const moved = await call('tracker_transition', { ticket: shop, transition_id: 'to-in_review' });
    expect(Date.now() - Date.parse(moved.status_since!)).toBeLessThan(60_000);
  });

  it('tracker_create files in the project and refuses a project without a tracker', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const t = await call('tracker_create', { project_id: 'shop', title: ' X ', body_md: '' });
    expect(t.title).toBe('X');
    expect(t.ref.key).toMatch(/^SHOP-9/);
    expect(controls.state.tickets.some((x) => x.ticket.ref.key === t.ref.key)).toBe(true);
    await expect(
      call('tracker_create', { project_id: 'home', title: 'X', body_md: '' }),
    ).rejects.toMatchObject({
      code: 'invalid_argument',
      message: 'Home has no tracker. Add one in Settings › Projects.',
    });
  });

  it('tracker_sources filters fixture hits; accounts without hits are unsupported', async () => {
    const { transport } = createMockTransport();
    setTransport(transport);
    const hits = await call('tracker_sources', { account_id: 'jira-acme', query: 'board' });
    expect(hits.map((h) => h.kind)).toEqual(['board', 'sprint']);
    expect(hits[1]!.view).toMatchObject({ current_iteration: true, who: 'mine', account: 'jira-acme' });
    await expect(call('tracker_sources', { account_id: 'gitlab-corp', query: '' })).rejects.toMatchObject({
      code: 'unsupported',
    });
  });

  it('work_finish on a dirty worktree returns Dirty unless forced', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const dirty = controls.state.work[1]!;
    const opts = { remove_worktree: true, delete_branch: false, force: false, transition_to: null };
    await expect(call('work_finish', { id: dirty.id, opts })).rejects.toMatchObject({ code: 'dirty' });
    await expect(
      call('work_finish', { id: dirty.id, opts: { ...opts, force: true } }),
    ).resolves.toMatchObject({
      state: { kind: 'finished' },
    });
  });

  it('work_start opens a focused tab bound to the item, sessions in the worktree (B5)', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const ticket = controls.state.tickets.find((t) => t.ticket.ref.key === 'SHOP-151')!.ticket.ref;
    const plan = await call('work_plan', { project_id: 'shop', source: { kind: 'ticket', ticket } });
    const item = await call('work_start', { plan });
    const layout = controls.state.layouts['shop']!;
    const tab = layout.tabs.find((t) => t.work_item_id === item.id)!;
    expect(layout.active_tab).toBe(tab.id);
    expect(tab.title).toBe('SHOP-151 Checkout: show tax breakdown');
    for (const id of item.session_ids) {
      const s = controls.state.sessions.find((x) => x.id === id)!;
      expect([s.cwd, s.work_item_id]).toEqual([plan.worktree_path, item.id]);
    }
    // Planning again shows the existing item's branch, not a fresh one.
    controls.state.work.find((w) => w.id === item.id)!.branch = 'feat/custom';
    const again = await call('work_plan', { project_id: 'shop', source: { kind: 'ticket', ticket } });
    expect([again.existing, again.branch]).toEqual([item.id, 'feat/custom']);
  });

  it('attempts: start 3, keep one, undo, commit (#672)', async () => {
    const { transport } = createMockTransport();
    setTransport(transport);
    const source = { kind: 'branch' as const, name: '', task: 'Try caching', repo: null };
    const plan = await call('work_plan', { project_id: 'shop', source });
    const items = await call('work_attempts_start', { plan, n: 3 });
    const b = plan.branch;
    expect(items.map((i) => i.branch)).toEqual([b, `${b}-2`, `${b}-3`]);
    expect(items.map((i) => i.attempt?.n)).toEqual([1, 2, 3]);
    expect(new Set(items.map((i) => i.session_ids[0])).size).toBe(3);
    const group = items[0]!.id;
    const dropped = (all: { attempt?: { dropped: boolean } | null }[]) => all.map((i) => i.attempt?.dropped);
    expect(dropped(await call('work_attempt_keep', { id: items[1]!.id }))).toEqual([true, false, true]);
    expect(dropped(await call('work_attempts_undo', { group }))).toEqual([false, false, false]);
    await call('work_attempt_keep', { id: items[1]!.id });
    const kept = await call('work_attempts_commit', { group });
    expect(kept.id).toBe(items[1]!.id);
    expect(kept.attempt).toBeNull();
    const rest = await call('work_attempts', { group });
    expect(rest.map((i) => [i.id, i.state.kind])).toEqual([
      [items[0]!.id, 'finished'],
      [items[2]!.id, 'finished'],
    ]);
    await expect(call('work_attempts_commit', { group })).rejects.toMatchObject({ code: 'conflict' });
    await expect(
      call('work_attempts_start', { plan: { ...plan, source: { ...source, task: null } }, n: 3 }),
    ).rejects.toMatchObject({ code: 'invalid_argument' });
  });

  it('workflow_runs_recent spans the workflows and every run state', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    const runs = await call('workflow_runs_recent', {});
    expect(new Set(runs.map((r) => r.workflow))).toEqual(
      new Set(['ticket-pass', 'feature-build', 'kelta-ticket-pass']),
    );
    expect(runs.every((r) => r.phases.length > 0)).toBe(true);
    const states = new Set(runs.map((r) => stateOfRun(r, controls.state.sessions)));
    expect(states).toEqual(new Set(['working', 'stalled', 'finished', 'needs', 'failed', 'turn']));
  });

  it('workflow_run_detail returns facts for a reporting run, none for a generic one, NotFound for an unknown id', async () => {
    const { transport } = createMockTransport();
    setTransport(transport);
    const runs = await call('workflow_runs_recent', {});
    const detailOf = (run_id: string) =>
      call('workflow_run_detail', {
        session_uuid: runs.find((r) => r.run_id === run_id)!.session_uuid,
        run_id,
      });

    const withFacts = await detailOf('wf_r3a7b8c9d');
    expect(withFacts.run.outcome).toBe('needs_you');
    const kinds = withFacts.facts.map((f) => f.fact.kind);
    expect(new Set(kinds)).toEqual(
      new Set(['subject', 'worktree', 'pr', 'check', 'decision', 'finding', 'question']),
    );
    expect(withFacts.facts.flatMap((f) => (f.fact.kind === 'check' ? [f.fact.status] : []))).toEqual([
      'passed',
      'failed',
    ]);
    expect(withFacts.facts.at(-1)!.source).toEqual({ kind: 'result' });
    expect(withFacts.run).toMatchObject({ ticket_key: 'SHOP-153', pr: { state: 'open' } });
    expect(withFacts.steps.map((s) => s.state)).toContain('pending');
    expect(withFacts.changed).toEqual({ files: 6, insertions: 214, deletions: 37 });
    expect(withFacts.run.review).toEqual({ account: 'github-acme', repo: 'acme/shop-api', number: 311 });
    await expect(call('review_get', { review: withFacts.run.review! })).resolves.toMatchObject({
      checks: expect.any(Array),
    });

    const failed = await detailOf('wf_f6a7b8c9');
    expect(failed.facts.map((f) => f.fact.kind)).toEqual(['check', 'failure']);
    expect(failed.steps.find((s) => s.state === 'failed')?.title).toBe('Code');
    expect(failed.logs.length).toBeGreaterThan(0);
    expect(failed.changed).toBeNull();

    const generic = await detailOf('wf_d4e5f6a7');
    expect(generic.facts).toEqual([]);
    expect(generic.changed).toBeNull();
    expect(generic.steps.flatMap((s) => s.agents).some((a) => a.commands.length > 0)).toBe(true);
    expect(generic.logs.length).toBeGreaterThan(0);
    expect(generic.result).toBeNull();

    await expect(call('workflow_run_detail', { session_uuid: 'x', run_id: 'wf_none' })).rejects.toMatchObject(
      {
        code: 'not_found',
      },
    );
  });

  it('delay parks every call of one command until reset', async () => {
    vi.useFakeTimers();
    try {
      const { transport, controls } = createMockTransport();
      setTransport(transport);
      controls.delay('workflow_runs_recent', 300);
      let done = false;
      void call('workflow_runs_recent', {}).then(() => (done = true));
      await vi.advanceTimersByTimeAsync(299);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(done).toBe(true);
      controls.reset();
      await call('workflow_runs_recent', {});
    } finally {
      vi.useRealTimers();
    }
  });

  it('reset restores the fixtures', async () => {
    const { transport, controls } = createMockTransport();
    setTransport(transport);
    await call('project_remove', { id: 'shop', kill_sessions: true });
    expect(controls.state.projects.some((p) => p.id === 'shop')).toBe(false);
    controls.reset();
    expect(controls.state.projects.some((p) => p.id === 'shop')).toBe(true);
    expect(controls.calls).toHaveLength(0);
  });
});
