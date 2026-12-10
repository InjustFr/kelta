import { afterEach, describe, expect, it } from 'vitest';

import type { WorkflowRecentRun } from '$lib/gen';
import { ui } from '$lib/stores';

import type { WorkItem } from '$lib/gen';

import { failedNote, keepText, lastMessage, openPage, retryLabel, stations } from './page';

const run = (over: Partial<WorkflowRecentRun>) =>
  ({ phases: [], status: null, ...over }) as WorkflowRecentRun;
const states = (s: ReturnType<typeof stations>) => s.map((x) => x.state);

afterEach(() => {
  ui.page = null;
});

describe('stations', () => {
  it('a ticket-pass run: its 9 phases, the ones before it passed, it now, the rest ahead', () => {
    const phases = ['Triage', 'Spec', 'Plan', 'Code', 'Gate', 'Review', 'PR and CI', 'Merge', 'Deploy'];
    const s = stations({ state: 'needs', run: run({ phases, phase: 'PR and CI' }), item: null });
    expect(s.map((x) => x.title)).toEqual(phases);
    expect(states(s)).toEqual([...Array(6).fill('passed'), 'now', 'ahead', 'ahead']);
  });

  it('a plain session: the five line stations, at Build', () => {
    const s = stations({ state: 'working', run: null, item: null });
    expect(s.map((x) => x.title)).toEqual(['Plan', 'Build', 'Review', 'Ship', 'Done']);
    expect(states(s)).toEqual(['passed', 'now', 'ahead', 'ahead', 'ahead']);
  });

  it('a failed run ends at its phase', () => {
    const phases = ['Triage', 'Spec', 'Code', 'Review', 'PR', 'Merge', 'Deploy'];
    const s = stations({
      state: 'failed',
      run: run({ phases, phase: 'Code', status: 'failed' }),
      item: null,
    });
    expect(states(s)).toEqual(['passed', 'passed', 'failed', 'ahead', 'ahead', 'ahead', 'ahead']);
  });

  it('a merged run is passed up to its last station', () => {
    const phases = ['Triage', 'Code', 'Deploy'];
    const s = stations({
      state: 'finished',
      run: run({
        phases,
        phase: 'Code',
        pr: { url: 'https://github.com/a/b/pull/1', state: 'merged' },
      }),
      item: null,
    });
    expect(states(s)).toEqual(['passed', 'passed', 'now']);
  });

  it('a finished plain session stays at its station', () => {
    const s = stations({ state: 'finished', run: null, item: null });
    expect(states(s)).toEqual(['passed', 'now', 'ahead', 'ahead', 'ahead']);
  });

  it("a run that declares no phases reads the five line stations, at its phase's", () => {
    const s = stations({ state: 'working', run: run({ phase: 'Code' }), item: null });
    expect(s.map((x) => x.title)).toEqual(['Plan', 'Build', 'Review', 'Ship', 'Done']);
    expect(states(s)).toEqual(['passed', 'now', 'ahead', 'ahead', 'ahead']);
  });
});

describe('lastMessage', () => {
  it('the full message when it extends the cut preview', () => {
    const full = 'a'.repeat(250) + ' Ship it?';
    expect(lastMessage(full, full.slice(0, 200) + '…')).toBe(full);
  });

  it('the preview when Claude asked something newer', () => {
    expect(lastMessage('Old stop message.', 'Which branch should I use?')).toBe('Which branch should I use?');
  });

  it('the full message alone, trimmed, when there is no preview', () => {
    expect(lastMessage('  Done.\n', undefined)).toBe('Done.');
  });

  it('null when neither exists', () => {
    expect(lastMessage(null, '')).toBeNull();
  });
});

describe('openPage', () => {
  it('keys the page by row id with key and title', () => {
    openPage({ id: 'x', key: 'SHOP-142', title: 'Rate-limit login' });
    expect(ui.page).toEqual({ id: 'x', title: 'SHOP-142 Rate-limit login' });
  });
});

describe('keep one', () => {
  it('names the kept attempt and the ones dropped', () => {
    expect(keepText(2, [1, 3])).toBe('Keep 2, drop 1 and 3');
    expect(keepText(2, [1])).toBe('Keep 2, drop 1');
  });

  it('a failed attempt says where it failed when a check is known', () => {
    expect(failedNote(3, '3 refund tests', 'gate')).toBe('Attempt 3 failed at gate: 3 refund tests');
    expect(failedNote(3, 'x')).toBe('Attempt 3 failed: x');
  });
});

describe('retryLabel', () => {
  const runRow = (phases: string[]) => ({ id: 'wf_1', run: run({ run_id: 'wf_1', phases }), item: null });
  const itemRow = (state: WorkItem['state']) => ({ id: 's1', run: null, item: { state } as WorkItem });

  it('a failed run restarts from its first phase', () => {
    expect(retryLabel(runRow(['Code', 'Gate']))).toBe('Restart from Code');
  });

  it('a failed run with no phases restarts from the start', () => {
    expect(retryLabel(runRow([]))).toBe('Restart from the start');
  });

  it('a failed work item names its step in words, not its id', () => {
    expect(retryLabel(itemRow({ kind: 'failed', step: 'worktree', message: 'x' }))).toBe(
      'Retry creating the branch folder',
    );
    expect(retryLabel(itemRow({ kind: 'failed', step: 'some_new_step', message: 'x' }))).toBe(
      'Retry some new step',
    );
  });

  it('anything else is a plain Retry', () => {
    expect(retryLabel(itemRow({ kind: 'active' }))).toBe('Retry');
    expect(retryLabel({ id: 's1', run: null, item: null })).toBe('Retry');
  });
});
