import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkItem } from '$lib/gen';
import { t } from '$lib/i18n/index.svelte';
import { eventsSubscribe } from '$lib/ipc/commands';
import { addTab, allPanes, makeTab, pane, setDetached, splitPane, updateTab } from '$lib/layout';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import {
  applyUiEvent,
  GLOBAL,
  layout,
  projects,
  reviews,
  sessions,
  settings,
  ui,
  work,
  workflowRuns,
} from '$lib/stores';

import { shownState, stateTime, wordOf } from '../home/lanes';
import { homeRows } from '../home/rows';
import SessionPage from './SessionPage.svelte';
import { paused, redirecting } from './plainSteer.svelte';
import { beginSteer, pendingOf } from './steer.svelte';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  work.byId = {};
  workflowRuns.list = [];
  layout.byProject = {};
  await Promise.all([work.load(), sessions.load(), projects.load(), settings.load()]);
  await layout.ensure('shop');
});

afterEach(() => vi.restoreAllMocks());

const item = (i: number): WorkItem => mock.state.work[i] as WorkItem;
const hostClaude = async (id: string): Promise<void> => {
  const s = mock.state.sessions.find((x) => x.id === id)!;
  s.claude = { ...s.claude!, host: 'terminal' };
  await sessions.load();
};
const mount = (id: string, tabId = 'tab-x') =>
  render(SessionPage, {
    props: {
      projectId: 'shop',
      tabId,
      paneId: 'p',
      content: { kind: 'work_item', id },
      visible: true,
      focused: true,
    },
  });

describe('Session page (work_item pane)', () => {
  it('a page over Home publishes the id of the row it resolved to; a missing row publishes none', async () => {
    await workflowRuns.load();
    const rows = homeRows(Date.now());
    const byItem = rows.find((r) => r.item && !r.run)!;
    const expected = [
      ['wf_f6a7b8c9', 'wf_f6a7b8c9'],
      ['0199a6b2-0000-7000-8000-000000000001', '0199a6b2-0000-7000-8000-000000000001'],
      [byItem.item!.id, byItem.id],
      ['no-such-id', null],
    ] as const;
    for (const [id, row] of expected) {
      const view = mount(id, GLOBAL);
      await waitFor(() => expect(ui.pageRow).toBe(row));
      view.unmount();
      expect(ui.pageRow).toBeNull();
    }
  });

  it('a work item without a row: header, and Log opens on a failed step; Skip step reruns the saga', async () => {
    mount(item(1).id);
    const log = await screen.findByTestId('story-log');
    expect(screen.getByTestId('session-title').textContent).not.toBe('');
    expect(log.hasAttribute('open')).toBe(true);
    expect(log.textContent).toMatch(/failed/);
    await fireEvent.click(screen.getByRole('button', { name: 'Skip step' }));
    await waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'work_retry_step')?.args).toMatchObject({
        step: 'skip:tracker_side_effects',
      }),
    );
  });

  it('a working Claude: its plan 3 of 5 done on the left, its activity and a steer box in the centre', async () => {
    await workflowRuns.load();
    await hostClaude('0199a6b2-0000-7000-8000-000000000001');
    mount('0199a6b2-0000-7000-8000-000000000001');
    const list = await screen.findByTestId('session-task-list');
    expect(list.querySelectorAll('li')).toHaveLength(5);
    expect(screen.getByTestId('session-tasks').querySelector('summary')!.textContent).toMatch(
      /Claude's plan\s*3 of 5 done/,
    );
    expect(list.querySelector('li[aria-current="step"]')!.textContent).toContain(
      'Cover the burst case in rate_limit_test.rs',
    );
    expect(screen.getByTestId('session-activity').textContent).toBe('Editing src/rate_limit.rs');
    expect(screen.getByPlaceholderText('Write to Claude while it works')).toBeTruthy();
    expect(screen.getByTestId('strip-map').querySelectorAll('li[aria-current="step"]')).toHaveLength(1);
  });

  it('a session that launches runs stays itself: a new run of it does not switch the page (#925)', async () => {
    const id = '0199a6b2-0000-7000-8000-000000000005';
    mock.state.sessions.find((x) => x.id === id)!.hosts_run = false;
    await sessions.load();
    const uuid = mock.state.sessions.find((x) => x.id === id)!.claude!.session_uuid;
    const live = mock.state.workflowRuns.find((r) => r.session_uuid === uuid)!;
    mock.state.workflowRuns = mock.state.workflowRuns.filter((r) => r.session_uuid !== uuid);
    await workflowRuns.load();
    mount(id);
    await waitFor(() =>
      expect(screen.getByTestId('session-title').textContent).toContain('Invoice rounding'),
    );
    expect(screen.queryByTestId('run-rail')).toBeNull();
    const title = screen.getByTestId('session-title').textContent;
    mock.state.workflowRuns.push({ ...live, run_id: 'wf_launched', ticket_key: null, status: null });
    await workflowRuns.load();
    await waitFor(() => expect(workflowRuns.list.some((r) => r.run_id === 'wf_launched')).toBe(true));
    expect(screen.queryByTestId('run-rail')).toBeNull();
    expect(screen.getByTestId('session-title').textContent).toBe(title);
  });

  it('a plain session has no strip map', async () => {
    mount(item(1).id);
    await screen.findByTestId('story-log');
    expect(screen.queryByTestId('strip-map')).toBeNull();
  });

  it('after Stop the page keeps the run row Home lists: its status and phases (#722)', async () => {
    await eventsSubscribe(applyUiEvent);
    await workflowRuns.load();
    const id = '0199a6b2-0000-7000-8000-000000000001';
    mount(id);
    await waitFor(() => expect(screen.getByTestId('strip-map').querySelectorAll('li')).toHaveLength(7));
    const s = mock.state.sessions.find((x) => x.id === id)!;
    Object.assign(s, {
      status: 'waiting_user',
      attention: 'none',
      stopped: true,
      last_output_ms: Date.now(),
    });
    mock.emit({ type: 'session.updated', session: structuredClone(s) });
    await waitFor(() => expect(screen.getByTestId('session-page').dataset.id).toBe('wf_a1b2c3d4'));
    expect(screen.getByTestId('session-status').textContent).toMatch(/^Working/);
    expect(screen.getByTestId('strip-map').querySelectorAll('li')).toHaveLength(7);
  });

  it('a review page opens on the diff: no reply box, the page keeps focus', async () => {
    await reviews.load({ kind: 'all' }, 'authored');
    mount('0199a6b2-0000-7000-8000-000000000008');
    await screen.findByTestId('diff-view');
    expect(screen.queryByTestId('claude-reply')).toBeNull();
    expect(screen.getByTestId('session-status').textContent).toBe('Review ready');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('session-page')));
  });

  it('an armed item whose Claude asks keeps its reply box, and the header button writes to Claude', async () => {
    const A003 = '0199a6b2-0000-7000-8000-00000000a003';
    const sid = '0199a6b2-0000-7000-8000-000000000008';
    await reviews.load({ kind: 'all' }, 'authored');
    work.upsert({ ...work.get(A003)!, auto_finish: true });
    sessions.byId[sid] = { ...sessions.byId[sid]!, status: 'needs_input' };
    mount(sid);
    await screen.findByTestId('diff-view');
    expect(screen.getByTestId('session-status').textContent).toMatch(/^Asks you/);
    expect(await screen.findByTestId('claude-reply')).toBeTruthy();
    expect(screen.getByTestId('session-reply').textContent?.trim()).toBe('Write to Claude');
  });

  it("the header's time in state is the Home row's time text", async () => {
    const id = '0199a6b2-0000-7000-8000-000000000008';
    const now = Date.parse('2026-10-09T09:03:00Z');
    vi.spyOn(Date, 'now').mockReturnValue(now);
    mount(id);
    const row = homeRows(now).find((r) => r.id === id)!;
    const time = await screen.findByTestId('session-time');
    expect(time.textContent).toBe(stateTime(now - row.since));
    expect(time.textContent).toBe('1 h 3 min');
  });

  it("the header's state word is the Home row's", async () => {
    const rows = homeRows();
    const firstOfState = rows.filter((r, i) => rows.findIndex((o) => shownState(o) === shownState(r)) === i);
    expect(firstOfState.length).toBeGreaterThanOrEqual(3);
    for (const r of firstOfState) {
      mount(r.id);
      const status = await screen.findByTestId('session-status');
      expect(status.textContent!.startsWith(t(wordOf(r)))).toBe(true);
      cleanup();
    }
  });

  it('a finished item without a row shows its full last message', async () => {
    mount('0199a6b2-0000-7000-8000-00000000a004');
    expect((await screen.findByTestId('session-said')).textContent).toContain(
      'I left the backoff constant at 3 tries',
    );
  });

  describe('a workflow run page', () => {
    const FACTS = 'wf_r3a7b8c9d';
    const detailCalls = () => mock.calls.filter((c) => c.cmd === 'workflow_run_detail');

    it('reads its detail once: subject link, workflow, branch, rail, aside, strip times', async () => {
      await workflowRuns.load();
      mount(FACTS);
      const rail = await screen.findByTestId('run-rail');
      expect(within(rail).getByTestId('run-subject').textContent).toContain('SHOP-153');
      expect(within(rail).getByTestId('run-pr').textContent).toContain('#311 open');
      expect(within(rail).getByTestId('run-checks').textContent).toMatch(/1 passed, 1 failed/);
      expect(within(rail).getByTestId('run-changed').textContent).toContain('+214 −37 in 6 files');
      expect(screen.getByTestId('run-aside').textContent).toContain('Retry up to three times');
      expect(screen.getByTestId('run-question').textContent).toContain('Ship');
      expect(screen.getByTestId('session-workflow').textContent).toMatch(/^ticket-pass, started /);
      expect(screen.getByTestId('session-branch').textContent).toBe('feat/SHOP-153');
      expect(screen.getByTestId('session-status').textContent).toBe('Your turn, Code');
      const notes = [...screen.getByTestId('strip-map').querySelectorAll('li')].map((li) => li.textContent);
      expect(notes.some((n) => /\d:\d\d.*, 2m 0s/.test(n ?? ''))).toBe(true);
      expect(notes.some((n) => n?.includes('Ahead'))).toBe(true);
      expect(detailCalls()).toHaveLength(1);

      await fireEvent.click(
        within(screen.getByTestId('session-title')).getByRole('link', { name: 'SHOP-153' }),
      );
      expect(mock.calls.find((c) => c.cmd === 'open_external')?.args).toEqual({
        url: 'https://acme.atlassian.net/browse/SHOP-153',
      });
    });

    it('refetches when the row changes, keeps the old content meanwhile, and not otherwise', async () => {
      await workflowRuns.load();
      mount(FACTS);
      await screen.findByTestId('run-rail');
      const reviewCalls = () => mock.calls.filter((c) => c.cmd === 'review_get').length;
      await waitFor(() => expect(reviewCalls()).toBe(1));
      await workflowRuns.load();
      await workflowRuns.load();
      expect(reviewCalls()).toBe(1);
      expect(detailCalls()).toHaveLength(1);
      mock.state.workflowRuns.find((r) => r.run_id === FACTS)!.last_activity_ms += 1000;
      await workflowRuns.load();
      expect(screen.getByTestId('run-rail')).toBeTruthy();
      await waitFor(() => expect(detailCalls()).toHaveLength(2));
    });

    it('a run whose files are gone says so and keeps the header and strip', async () => {
      await workflowRuns.load();
      mock.state.workflowRuns.find((r) => r.run_id === FACTS)!.session_uuid = 'gone';
      mount(FACTS);
      expect((await screen.findByTestId('run-error')).textContent).toBe("Kelta can't read this run's files.");
      expect(screen.getByTestId('session-header')).toBeTruthy();
      expect(screen.getByTestId('strip-map')).toBeTruthy();
      expect(screen.queryByTestId('run-rail')).toBeNull();
    });

    it('a run that reports nothing has no PR or checks, and says so on the right', async () => {
      await workflowRuns.load();
      mount('wf_d4e5f6a7');
      const rail = await screen.findByTestId('run-rail');
      expect(within(rail).getByTestId('run-subject').textContent).toContain('No subject reported');
      expect(within(rail).getByText('Run arguments')).toBeTruthy();
      expect(within(rail).queryByTestId('run-pr')).toBeNull();
      expect(within(rail).queryByTestId('run-checks')).toBeNull();
      expect(within(rail).queryByTestId('run-changed')).toBeNull();
      expect(screen.getByTestId('run-aside').textContent).toContain('No decisions reported.');
      expect(screen.getByTestId('run-aside').textContent).toContain('No findings reported.');
      expect(screen.getByTestId('run-log').textContent).toContain('Log (3 lines)');
    });

    it('follows the successor run once a steer makes one, and drops the pending steer', async () => {
      await workflowRuns.load();
      mount(FACTS);
      await screen.findByTestId('run-rail');
      const old = mock.state.workflowRuns.find((r) => r.run_id === FACTS)!;
      const at = Date.now();
      beginSteer({
        run_id: FACTS,
        session_uuid: old.session_uuid,
        workflow: old.workflow,
        ticket_key: old.ticket_key,
        control: 'redirect',
        at,
        since: at,
        from: 'Code',
        copy: false,
      });
      expect(detailCalls()).toHaveLength(1);
      mock.state.workflowRuns.push({
        ...old,
        run_id: 'wf_successor',
        started_at_ms: at + 1000,
        last_activity_ms: at + 1000,
        ended_at_ms: null,
        status: null,
        outcome: 'running',
      });
      await workflowRuns.load();
      await waitFor(() =>
        expect(detailCalls().map((c) => (c.args as { run_id: string }).run_id)).toContain('wf_successor'),
      );
      expect(pendingOf(FACTS)).toBeUndefined();
      expect(await screen.findByTestId('run-rail')).toBeTruthy();
      expect(screen.queryByText('Work item not found')).toBeNull();
    });

    it('follows the successor of a run with no ticket instead of snapping back to the old run', async () => {
      const NOTICKET = 'wf_d4e5f6a7';
      await workflowRuns.load();
      mount(NOTICKET);
      await screen.findByTestId('run-rail');
      const old = mock.state.workflowRuns.find((r) => r.run_id === NOTICKET)!;
      expect(old.ticket_key).toBeNull();
      const at = Date.now();
      beginSteer({
        run_id: NOTICKET,
        session_uuid: old.session_uuid,
        workflow: old.workflow,
        ticket_key: null,
        control: 'redirect',
        at,
        since: at,
        from: null,
        copy: false,
      });
      mock.state.workflowRuns.push({
        ...old,
        run_id: 'wf_successor2',
        started_at_ms: at + 1000,
        last_activity_ms: at + 1000,
        ended_at_ms: null,
        status: null,
        outcome: 'running',
      });
      await workflowRuns.load();
      await waitFor(() =>
        expect(detailCalls().map((c) => (c.args as { run_id: string }).run_id)).toContain('wf_successor2'),
      );
      expect(pendingOf(NOTICKET)).toBeUndefined();
      const last = detailCalls().at(-1)!.args as { run_id: string };
      expect(last.run_id).toBe('wf_successor2');
    });

    it("a session that only carries a run keeps today's page", async () => {
      await workflowRuns.load();
      mount('0199a6b2-0000-7000-8000-000000000001');
      await fireEvent.click(await screen.findByRole('tab', { name: /plan/ }));
      await screen.findByTestId('session-task-list');
      expect(screen.queryByTestId('run-aside')).toBeNull();
      expect(screen.queryByTestId('run-rail')).toBeNull();
      expect(detailCalls()).toHaveLength(0);
    });
  });

  describe('a plain session page (#902)', () => {
    const WORKING = '0199a6b2-0000-7000-8000-000000000001';
    const PASTE = (text: string) => `\x1b[200~${text}\x1b[201~`;
    const writes = () =>
      mock.calls
        .filter((c) => c.cmd === 'session_write')
        .map((c) => new TextDecoder().decode((c.args as { data: Uint8Array }).data));
    const first = () => mock.state.sessions.find((x) => x.id === WORKING)!;
    beforeEach(async () => {
      vi.spyOn(workflowRuns, 'watch').mockReturnValue(() => {});
      paused.clear();
      redirecting.clear();
      await hostClaude(WORKING);
    });

    it('working: the steer field with its buttons, the activity, the aside and the left rail', async () => {
      await work.refreshStatus();
      mount(WORKING);
      const field = await screen.findByRole('textbox', { name: 'Write to Claude' });
      expect(field.tagName).toBe('TEXTAREA');
      for (const name of ['Send note', 'Redirect', 'Pause'])
        expect(screen.getByRole('button', { name })).toBeTruthy();
      expect(screen.queryByTestId('session-reply')).toBeNull();
      expect(screen.getByText('What Claude is doing')).toBeTruthy();
      expect(screen.getByText('Activity, newest first')).toBeTruthy();
      const aside = screen.getByTestId('session-aside');
      expect(within(aside).getByText('What you asked for')).toBeTruthy();
      expect(within(aside).getByText('How to steer')).toBeTruthy();
      expect(screen.getByTestId('session-tests').textContent).toContain('Tests Claude ran');
      expect(screen.getByTestId('session-changed').textContent).toContain('Changed so far');
    });

    it('Enter sends a note, Shift+Enter adds a line, Mod+Enter redirects, Esc keeps the draft', async () => {
      mount(WORKING);
      const field = (await screen.findByRole('textbox', { name: 'Write to Claude' })) as HTMLTextAreaElement;
      await fireEvent.input(field, { target: { value: 'look at auth' } });
      await fireEvent.keyDown(field, { key: 'Enter', shiftKey: true });
      expect(writes()).toEqual([]);
      await fireEvent.keyDown(field, { key: 'Escape' });
      expect(field.value).toBe('look at auth');
      await fireEvent.keyDown(field, { key: 'Enter' });
      await waitFor(() => expect(writes()).toEqual([PASTE('look at auth'), '\r']));
      expect(field.value).toBe('');
      await fireEvent.input(field, { target: { value: 'do b' } });
      await fireEvent.keyDown(field, { key: 'Enter', metaKey: true });
      await waitFor(() => expect(writes().slice(2)).toEqual(['\x1b', PASTE('do b'), '\r']));
    });

    it('idle: no Your turn word, the panel, no header field, no Redirect or Pause', async () => {
      first().status = 'waiting_user';
      await sessions.load();
      mount(WORKING);
      const panel = await screen.findByTestId('session-turn');
      expect(screen.getByTestId('session-status').textContent).not.toMatch(/Your turn/);
      expect(panel.textContent).not.toMatch(/Your turn/);
      expect(screen.getByTestId('claude-reply')).toBeTruthy();
      expect(screen.queryByTestId('steer-field')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Redirect' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    });

    it('the footer follows the focus: Pause on the page, the field keys in the field, Continue after Pause', async () => {
      await eventsSubscribe(applyUiEvent);
      mount(WORKING);
      const field = await screen.findByRole('textbox', { name: 'Write to Claude' });
      const footer = () => screen.getByTestId('key-footer').textContent;
      expect(footer()).toContain('Pause');
      await fireEvent.focusIn(field);
      for (const label of ['Send note', 'Redirect', 'New line', 'Leave the field, draft kept'])
        expect(footer()).toContain(label);
      await fireEvent.focusOut(field);
      await fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
      await waitFor(() => expect(writes()).toEqual(['\x1b']));
      mock.emit({
        type: 'session.updated',
        session: { ...structuredClone(first()), status: 'waiting_user', last_output_ms: Date.now() },
      });
      expect((await screen.findByTestId('session-turn-heading')).textContent).toBe('Paused');
      await fireEvent.focusOut(screen.getByTestId('claude-reply'));
      expect(footer()).toContain('Continue');
      await fireEvent.click(screen.getByTestId('session-continue'));
      await waitFor(() => expect(writes().slice(1)).toEqual([PASTE('continue'), '\r']));
      await waitFor(() => expect(screen.queryByTestId('session-continue')).toBeNull());
    });

    it('asking: the word is Asks you and the reply panel stays', async () => {
      first().status = 'needs_input';
      await sessions.load();
      mount(WORKING);
      await screen.findByTestId('session-turn');
      expect(screen.getByTestId('session-status').textContent).toMatch(/^Asks you/);
      expect(screen.getByTestId('session-turn-heading').textContent).toBe('Asks you');
    });

    it('without an item and a first prompt there is nothing asked for and no changes', async () => {
      const s = first();
      s.work_item_id = null;
      s.claude = { ...s.claude!, first_prompt: null };
      s.status = 'waiting_user';
      await sessions.load();
      mount(WORKING);
      await screen.findByTestId('session-turn');
      expect(screen.queryByText('What you asked for')).toBeNull();
      expect(screen.queryByText('What changed')).toBeNull();
      expect(screen.queryByText('Looks done, open review')).toBeNull();
      expect(screen.queryByText('Full diff')).toBeNull();
    });
  });
  describe('the terminal in place (#915)', () => {
    const LIVE = '0199a6b2-0000-7000-8000-000000000001';
    const live = () => mock.state.sessions.find((x) => x.id === LIVE)!;
    beforeEach(() => {
      vi.spyOn(workflowRuns, 'watch').mockReturnValue(() => {});
      paused.clear();
    });

    it('a live Claude in Kelta shows its terminal in the centre, not the summary', async () => {
      mount(LIVE);
      const panes = await screen.findAllByTestId('terminal-pane');
      const pane = panes.find((p) => p.dataset.sessionId === LIVE)!;
      expect(pane).toBeTruthy();
      expect(within(screen.getByTestId('session-centre')).getAllByTestId('terminal-pane')).toEqual(panes);
      expect(screen.queryByTestId('session-turn')).toBeNull();
      expect(screen.queryByTestId('session-said')).toBeNull();
      expect(screen.queryByTestId('session-terminal')).toBeNull();
    });

    it('Open terminal swaps the centre for the panes, Hide terminal swaps back', async () => {
      await hostClaude(LIVE);
      live().status = 'waiting_user';
      await sessions.load();
      mount(LIVE);
      await screen.findByTestId('session-turn');
      expect(screen.queryAllByTestId('terminal-pane')).toEqual([]);
      await fireEvent.click(screen.getByTestId('session-terminal'));
      expect((await screen.findAllByTestId('terminal-pane')).length).toBeGreaterThan(0);
      expect(screen.getByTestId('session-terminal').textContent).toContain('Hide terminal');
      await fireEvent.click(screen.getByTestId('session-terminal'));
      await screen.findByTestId('session-turn');
      expect(screen.queryAllByTestId('terminal-pane')).toEqual([]);
    });

    it('a tab that only has panes gets a header and the panes, nothing else', async () => {
      mount('tab:shop:shop-t3');
      const centre = await screen.findByTestId('session-centre');
      expect(centre.querySelector('[data-testid="pane-diagnostics"], .pane')).toBeTruthy();
      expect(screen.getByTestId('session-kind').textContent).toContain('Diagnostics');
      for (const id of ['session-status', 'session-left', 'session-reply', 'session-stop'])
        expect(screen.queryByTestId(id)).toBeNull();
    });

    it('the centre draws every pane of the tab but the work_item one', async () => {
      const tab = () => layout.get('shop')!.tabs.find((t) => t.id === 'shop-t1')!;
      layout.update('shop', (l) =>
        updateTab(l, 'shop-t1', (t) => ({
          ...t,
          root: splitPane(t.root, 'shop-p1', 'row', pane({ kind: 'work_item', id: item(0).id }, 'wi')),
        })),
      );
      mount(LIVE);
      await screen.findAllByTestId('terminal-pane');
      expect(screen.getAllByTestId('pane').map((p) => p.dataset.paneId)).toEqual(
        allPanes(tab().root)
          .map((p) => p.id)
          .filter((id) => id !== 'wi'),
      );
    });

    it('a detached tab shows the two window buttons', async () => {
      layout.update('shop', (l) => setDetached(l, 'shop-t1', true));
      mount(LIVE);
      expect(await screen.findByRole('button', { name: 'Show window' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Move back here' })).toBeTruthy();
      expect(screen.queryByTestId('terminal-pane')).toBeNull();
    });

    it('closing the last pane of a review page shows the diff again', async () => {
      const id = '0199a6b2-0000-7000-8000-000000000008';
      await layout.ensure('kelta-tools');
      mount(id);
      await screen.findAllByTestId('diff-row');
      await fireEvent.click(screen.getByTestId('session-terminal'));
      await screen.findByTestId('terminal-pane');
      layout.update('kelta-tools', (l) => ({ ...l, tabs: l.tabs.filter((t) => t.id !== 'kt-t1') }));
      await waitFor(() => expect(screen.queryByTestId('terminal-pane')).toBeNull());
      expect((await screen.findAllByTestId('diff-row')).length).toBeGreaterThan(0);
    });

    it('a host Claude, a finished session and a failed one keep their centre', async () => {
      await hostClaude(LIVE);
      live().status = 'waiting_user';
      await sessions.load();
      mount(LIVE);
      await screen.findByTestId('session-turn');
      expect(screen.queryByTestId('terminal-pane')).toBeNull();
      cleanup();
      mount('0199a6b2-0000-7000-8000-00000000a004');
      await screen.findByTestId('session-said');
      expect(screen.queryByTestId('terminal-pane')).toBeNull();
    });

    it('a dormant Claude is parked until Resume, and opening the page attaches nothing', async () => {
      Object.assign(live(), { lifecycle: 'dormant', status_at_ms: Date.now() });
      await sessions.load();
      await layout.ensure('shop');
      mount(LIVE);
      const resume = await screen.findByTestId('session-resume');
      expect(screen.getByText('Resume it to keep working here.')).toBeTruthy();
      expect(screen.queryAllByTestId('terminal-pane')).toEqual([]);
      expect(mock.calls.some((c) => c.cmd === 'session_attach')).toBe(false);
      await fireEvent.click(resume);
      expect((await screen.findAllByTestId('terminal-pane')).length).toBeGreaterThan(0);
    });

    it('paused: the header says Paused and Continue sends continue; Looks done opens the review', async () => {
      live().status = 'waiting_user';
      await sessions.load();
      mount(LIVE);
      await screen.findAllByTestId('terminal-pane');
      expect(screen.getByTestId('session-ship-open')).toBeTruthy();
      await fireEvent.click(screen.getByRole('tab', { name: 'Tests and changes' }));
      expect(screen.getByTestId('session-changed')).toBeTruthy();
      paused.add(LIVE);
      expect((await screen.findByTestId('session-status')).textContent).toMatch(/^Paused/);
      await fireEvent.click(screen.getByTestId('session-continue'));
      await waitFor(() =>
        expect(
          mock.calls
            .filter((c) => c.cmd === 'session_write')
            .map((c) => new TextDecoder().decode((c.args as { data: Uint8Array }).data)),
        ).toContain('\x1b[200~continue\x1b[201~'),
      );
    });

    it('the Back button is at the left of the header and leaves the page', async () => {
      const { ui } = await import('$lib/stores');
      ui.view = 'overview';
      ui.page = { id: LIVE, title: 'x' };
      render(SessionPage, {
        props: {
          projectId: 'shop',
          tabId: GLOBAL,
          paneId: 'p',
          content: { kind: 'work_item', id: LIVE },
          visible: true,
          focused: true,
        },
      });
      const back = await screen.findByTestId('session-back');
      expect(back.textContent).toContain('Home');
      expect(back.getAttribute('aria-label')).toBe('Back to Home');
      expect(back.title).toMatch(/\(Esc\)$/);
      expect(screen.getByTestId('session-header').firstElementChild).toBe(back);
    });

    it('the not-found state has the Back button too', async () => {
      render(SessionPage, {
        props: {
          projectId: 'shop',
          tabId: GLOBAL,
          paneId: 'p',
          content: { kind: 'work_item', id: 'nope' },
          visible: true,
          focused: true,
        },
      });
      expect(await screen.findByText('Work item not found')).toBeTruthy();
      expect(screen.getByTestId('session-back')).toBeTruthy();
    });
  });
});

describe('a failed work item whose tab already holds panes', () => {
  it('offers its terminal', async () => {
    const w = { ...work.get(item(1).id)!, id: 'w-setup', session_ids: [] };
    work.upsert(w);
    await layout.ensure(w.project_id);
    const shell = sessions.all.find((s) => s.kind.type === 'shell' && s.lifecycle === 'live')!;
    sessions.upsert({ ...shell, id: 'setup-shell', project_id: w.project_id, work_item_id: w.id });
    const progress = pane({ kind: 'work_item', id: w.id });
    const terminal = pane({ kind: 'terminal', session_id: 'setup-shell' });
    const root = splitPane(progress, progress.id, 'row', terminal);
    layout.update(w.project_id, (l) => addTab(l, { ...makeTab('setup', root), work_item_id: w.id }));
    ui.pageTerm = false;
    mount(w.id, GLOBAL);
    expect(await screen.findByTestId('failed-terminal')).toBeTruthy();
    expect((screen.getByTestId('session-terminal') as HTMLButtonElement).disabled).toBe(false);
  });
});
