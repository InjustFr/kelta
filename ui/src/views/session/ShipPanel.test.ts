import { fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { beforeEach, describe, expect, it } from 'vitest';

import type { ProjectInfo, WorkItem } from '$lib/gen';
import { createMockTransport, type MockControls } from '$lib/ipc/mock';
import { setTransport } from '$lib/ipc/transport';
import { t } from '$lib/i18n/index.svelte';
import { layout, projects, reviews, sessions, settings, work, workflowRuns } from '$lib/stores';

import { detailOf, wordOf } from '../home/lanes';
import { homeRows } from '../home/rows';
import { prOf } from '../work/live';
import { ReviewDraft } from './review.svelte';
import ShipPanel from './ShipPanel.svelte';

let mock: MockControls;
let item: WorkItem;
let project: ProjectInfo;

beforeEach(async () => {
  const created = createMockTransport();
  mock = created.controls;
  setTransport(created.transport);
  work.byId = {};
  layout.byProject = {};
  await Promise.all([projects.load(), sessions.load(), work.load(), settings.load(), workflowRuns.load()]);
  await reviews.load({ kind: 'all' }, 'authored');
  item = mock.state.work.find((w) => w.state.kind === 'pr_open')!;
  project = projects.byId(item.project_id)!;
});

const mount = (deploy: boolean | null) =>
  render(ShipPanel, {
    props: {
      item,
      project: { ...project, deploy_after_merge: deploy },
      draft: new ReviewDraft(item.id),
      active: true,
    },
  });

describe('ShipPanel', () => {
  it('hides Then deploy for a project with no deploy step', () => {
    mount(null);
    expect(screen.queryByTestId('ship-deploy')).toBeNull();
  });

  it.each([
    ['success', {}, 'Review ready', 'Review ready', 'ship-approve', true],
    [
      'failed',
      { ci: 'failure', failed_check_names: ['lint'] },
      'Checks failed',
      'Your turn, Checks failed',
      'ship-fix',
      false,
    ],
    [
      'conflict',
      { mergeable: false },
      'Conflicts with main',
      'Your turn, Conflicts with main',
      'ship-rebase',
      false,
    ],
    ['none', { ci: 'none' }, 'Review ready', 'Review ready', 'ship-approve', true],
  ] as const)(
    '%s: the panel title and the page status word agree',
    (_, patch, title, status, primary, open) => {
      Object.assign(prOf(item)!, patch);
      const row = homeRows().find((r) => r.id === item.id || r.item?.id === item.id)!;
      mount(null);
      expect(screen.getByTestId('ship-title').textContent).toBe(title);
      expect([t(wordOf(row)), detailOf(row)].filter(Boolean).join(', ')).toBe(status);
      expect(screen.getByTestId(primary)).toBeTruthy();
      expect(screen.getByTestId('ship-decision').classList.contains('open')).toBe(open);
    },
  );

  it('a green PR merges now, not after CI', () => {
    mount(null);
    const label = screen.getByTestId('ship-approve').textContent!;
    expect(label).toContain('Approve and merge');
    expect(label).not.toContain('after CI');
  });

  it('says sending cancels the merge only while armed', () => {
    const { unmount } = mount(null);
    expect(screen.getByTestId('ship-cancels').classList.contains('off')).toBe(true);
    unmount();
    item = { ...item, auto_finish: true };
    mount(null);
    const said = screen.getByTestId('ship-cancels');
    expect(said.classList.contains('off')).toBe(false);
    expect(said.textContent).toContain('Sending changes back cancels the merge.');
  });

  it('armed, it offers Cancel the merge in place of Approve, and that disarms', async () => {
    item = { ...item, auto_finish: true };
    mount(null);
    expect(screen.queryByTestId('ship-approve')).toBeNull();
    await fireEvent.click(screen.getByTestId('ship-merge-cancel'));
    await waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'work_disarm_merge')?.args).toMatchObject({ id: item.id }),
    );
  });

  it('a project with a deploy step ticks it by default and Approve stores it', async () => {
    mount(true);
    const box = screen.getByTestId('ship-deploy') as HTMLInputElement;
    expect(box.checked).toBe(true);
    await fireEvent.click(screen.getByTestId('ship-approve'));
    await waitFor(() =>
      expect(mock.calls.find((c) => c.cmd === 'work_arm_merge')?.args).toMatchObject({
        id: item.id,
        deploy: true,
      }),
    );
  });
});
