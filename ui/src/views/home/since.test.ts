import { describe, expect, it } from 'vitest';

import type { WorkEvent, WorkItem, WorkStatus } from '$lib/gen';

import { resumable, rowOf, summaryOf, wordOf } from './since';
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

describe('summaryOf', () => {
  const merged = ev({ kind: 'merged' });
  const failed = ev({ kind: 'failed', phase: 'gate', reason: 'r' });
  const released = ev({ kind: 'released', tag: 'v1' });
  it('counts released, merged and failed in that order', () => {
    expect(summaryOf([merged, failed, merged, released])).toBe('1 released, 2 merged, 1 failed');
  });
  it('falls back to a count of events', () => {
    expect(summaryOf([ev({ kind: 'stopped' })])).toBe('1 event');
    expect(summaryOf([ev({ kind: 'stopped' }), ev({ kind: 'finished_no_changes' })])).toBe('2 events');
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
