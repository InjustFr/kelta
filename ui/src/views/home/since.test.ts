import { describe, expect, it } from 'vitest';

import type { WorkEvent, WorkItem, WorkStatus } from '$lib/gen';

import { onePerItem, resumable, rowOf, summaryOf, wordOf } from './since';
import type { HomeRow } from './rows';

const ev = (status: WorkStatus, words = 'raw words'): WorkEvent => ({
  seq: 1,
  work_item_id: 'w1',
  project_id: 'p1',
  title: 'T',
  at: '2026-12-09T20:14:00Z',
  status,
  words,
});

describe('wordOf', () => {
  it.each<[WorkStatus, string]>([
    [{ kind: 'released', tag: 'v1' }, 'Released'],
    [{ kind: 'merged' }, 'Merged'],
    [{ kind: 'review_ready', pr: 1, url: 'u' }, 'PR opened'],
    [{ kind: 'review_ready', pr: 1, url: 'u', ci: null }, 'PR opened'],
    [{ kind: 'review_ready', pr: 1, url: 'u', ci: 'success' }, 'CI passing'],
    [{ kind: 'review_ready', pr: 1, url: 'u', ci: 'failure' }, 'CI failing'],
    [{ kind: 'review_ready', pr: 1, url: 'u', ci: 'error' }, 'CI failing'],
    [{ kind: 'finished_no_changes' }, 'Finished'],
    [{ kind: 'stopped' }, 'Stopped'],
    [{ kind: 'failed', phase: 'gate', reason: 'r' }, 'Failed at gate'],
    [{ kind: 'failed', phase: '', reason: 'r' }, 'Failed'],
    [{ kind: 'stalled' }, 'raw words'],
  ])('%j reads %s', (status, word) => {
    expect(wordOf(ev(status))).toBe(word);
  });
});

describe('onePerItem', () => {
  const a = { ...ev({ kind: 'released', tag: 'v1' }), seq: 3 };
  const b = { ...ev({ kind: 'merged', sha: null }), seq: 2 };
  const c = { ...ev({ kind: 'failed', phase: 'gate', reason: 'r' }), seq: 1, work_item_id: 'w2' };
  it('keeps the latest event of each work item', () => {
    expect(onePerItem([a, b, c]).map((e) => e.seq)).toEqual([3, 1]);
    expect(summaryOf(onePerItem([a, b, c])).map((p) => p.text)).toEqual(['1 released', '1 failed']);
  });
});

describe('summaryOf', () => {
  const merged = ev({ kind: 'merged' });
  const failed = ev({ kind: 'failed', phase: 'gate', reason: 'r' });
  const released = ev({ kind: 'released', tag: 'v1' });
  const ci = ev({ kind: 'review_ready', pr: 1, url: 'u', ci: 'failure' });
  it('counts released, merged, failed and CI failing in that order', () => {
    expect(summaryOf([ci, merged, failed, merged, released]).map((p) => p.text)).toEqual([
      '1 released',
      '2 merged',
      '1 failed',
      '1 CI failing',
    ]);
  });
  it('marks failures and CI failures, not the rest', () => {
    expect(summaryOf([ci, merged, failed, released]).map((p) => p.fail)).toEqual([false, false, true, true]);
  });
  it('a passing CI is not a failure', () => {
    expect(summaryOf([ev({ kind: 'review_ready', pr: 1, url: 'u', ci: 'success' })])).toEqual([
      { text: '1 event', fail: false },
    ]);
  });
  it('falls back to a count of events', () => {
    expect(summaryOf([ev({ kind: 'stopped' })])).toEqual([{ text: '1 event', fail: false }]);
    expect(summaryOf([ev({ kind: 'stopped' }), ev({ kind: 'finished_no_changes' })])).toEqual([
      { text: '2 events', fail: false },
    ]);
  });
});

describe('resumable', () => {
  const item = (kind: WorkItem['state']['kind']) => ({ state: { kind } }) as WorkItem;
  it.each(['active', 'pr_open', 'merged', 'pr_closed'] as const)('%s reopens', (k) => {
    expect(resumable(item(k))).toBe(true);
  });
  it.each(['finished', 'planned', 'starting', 'queued'] as const)('%s does not', (k) => {
    expect(resumable(item(k))).toBe(false);
  });
  it('a failed item is never resumed from an event', () => {
    expect(resumable({ state: { kind: 'failed', step: 's', message: 'm' } } as WorkItem)).toBe(false);
  });
});

describe('rowOf', () => {
  const session = { id: 'r1', session: { work_item_id: 'w1' }, run: null } as unknown as HomeRow;
  const run = {
    id: 'wf_1',
    session: { work_item_id: 'other' },
    run: { run_id: 'wf_1' },
  } as unknown as HomeRow;
  it('matches a session row by its work item', () => {
    expect(rowOf([run, session], 'w1', undefined)).toBe(session);
  });
  it('matches a run row by the run-<id> work item or by the claim', () => {
    expect(rowOf([session, run], 'run-wf_1', undefined)).toBe(run);
    expect(rowOf([session, run], 'w9', { run: { run_id: 'wf_1' } } as WorkItem)).toBe(run);
  });
  it('finds nothing for work that left Home', () => {
    expect(rowOf([session, run], 'w9', { run: null } as WorkItem)).toBeUndefined();
  });
});
