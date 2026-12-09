import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';

import type { WorkItem } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { layout, projects, sessions, settings, work } from '$lib/stores';

import SessionPage from './SessionPage.svelte';

let mock: MockControls;

beforeEach(async () => {
  const created = createMockTransport({ settings: { 'app.tracker_views': true } });
  mock = created.controls;
  setTransport(created.transport);
  work.byId = {};
  layout.byProject = {};
  await Promise.all([work.load(), sessions.load(), projects.load(), settings.load()]);
});

const item = (i: number): WorkItem => mock.state.work[i] as WorkItem;
const mount = (id: string) =>
  render(SessionPage, {
    props: {
      projectId: 'shop',
      tabId: 'tab-x',
      paneId: 'p',
      content: { kind: 'work_item', id },
      visible: true,
      focused: true,
    },
  });

describe('Session page (work_item pane)', () => {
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

  it('a Your turn page opens with the reply focused, without the while-it-works placeholder', async () => {
    mount('0199a6b2-0000-7000-8000-000000000008');
    const reply = await screen.findByTestId('claude-reply');
    expect(screen.getByTestId('session-status').textContent).toMatch(/^Your turn/);
    expect(reply.getAttribute('placeholder')).toBe('Reply to Claude');
    await waitFor(() => expect(document.activeElement).toBe(reply));
  });
});
