import { describe, expect, it } from 'vitest';

import * as samples from '$lib/gen/fixtures';

import { phaseOf, type PhaseGit, type PhaseItem, type PhasePr } from './phase';
import {
  CLAUDE,
  DEPLOY,
  decisionMark,
  lineOf,
  MERGE,
  PR,
  REVIEW,
  stage,
  stateOfStage,
  TICKET,
  workHeader,
  workStage,
  type Mark,
} from './stage';

const item = { pr_url: null, review: null, feedback_at: null };

describe('workStage (#399)', () => {
  it('a diff to review sits with Claude, my move', () => {
    expect(workStage(item, { id: 'to_review', lamp: 'done', section: 'to_review' }, null, true)).toEqual({
      at: CLAUDE,
      reached: CLAUDE,
      mark: 'turn',
    });
  });

  it('back with Claude after review: the line runs to Review, the mark on Claude', () => {
    const back = { ...item, pr_url: 'https://h/p/1', feedback_at: '2026-10-01T00:00:00Z' };
    expect(workStage(back, { id: 'to_review', lamp: 'done', section: 'to_review' }, null, true)).toEqual({
      at: CLAUDE,
      reached: REVIEW,
      mark: 'turn',
    });
  });

  it('red checks are broken at PR; a PR in review waits at Review', () => {
    const pr = { ...item, pr_url: 'https://h/p/1' };
    expect(workStage(pr, { id: 'checks_failed', lamp: 'error', section: 'fix' }, null, true)).toMatchObject({
      at: PR,
      mark: 'broken',
    });
    expect(workStage(pr, { id: 'in_review', lamp: 'none', section: 'in_flight' }, null, false)).toEqual({
      at: REVIEW,
      reached: REVIEW,
      mark: 'wait',
    });
  });

  it('approved waits to merge; a ticket waiting for its deploy is at Deploy', () => {
    expect(
      workStage(item, { id: 'approved', lamp: 'none', section: 'ship' }, { decision: 'approved' }, true).at,
    ).toBe(MERGE);
    expect(workStage(item, { id: 'merged', lamp: 'none', section: 'ship' }, null, false, true)).toEqual({
      at: DEPLOY,
      reached: DEPLOY,
      mark: 'wait',
    });
  });
});

describe('workHeader (#428): the mark per phase row of FLOW §2.2', () => {
  const w = (patch: Partial<PhaseItem> = {}): PhaseItem => ({ ...samples.workItem, ...patch });
  const git = (patch: Partial<PhaseGit> = {}): PhaseGit => ({
    ahead: 0,
    behind: 0,
    dirty: false,
    unpushed: false,
    files: 0,
    insertions: 0,
    deletions: 0,
    missing: false,
    ...patch,
  });
  const pr = (patch: Partial<PhasePr> = {}): PhasePr => ({
    ...samples.reviewDetail.review,
    kind: 'authored',
    decision: null,
    ci: 'pending',
    mergeable: true,
    my_state: null,
    ...patch,
  });
  const claude = (status: string) => ({ ...samples.sessionInfo, status }) as typeof samples.sessionInfo;
  const withPr = { pr_url: 'https://github.com/acme/shop-api/pull/311', state: { kind: 'pr_open' as const } };

  const rows: [
    string,
    PhaseItem,
    ReturnType<typeof claude> | null,
    PhasePr | null,
    PhaseGit | null,
    number,
    Mark,
  ][] = [
    [
      'failed',
      w({ state: { kind: 'failed', step: 'worktree', message: 'x' } }),
      null,
      null,
      null,
      CLAUDE,
      'broken',
    ],
    ['starting', w({ state: { kind: 'starting' } }), null, null, null, CLAUDE, 'wait'],
    ['needs_you', w({ review_due: true }), claude('needs_input'), null, null, CLAUDE, 'you'],
    ['working', w({ review_due: true }), claude('working'), null, null, CLAUDE, 'wait'],
    ['to_review', w({ review_due: true }), claude('done'), null, git(), CLAUDE, 'turn'],
    ['ready', w(), null, null, git({ ahead: 2 }), PR, 'wait'],
    ['checks_failed', w(withPr), null, pr({ ci: 'failure' }), git(), PR, 'broken'],
    ['in_review', w(withPr), null, pr(), git(), REVIEW, 'wait'],
    ['changes_requested', w(withPr), null, pr({ decision: 'changes_requested' }), git(), REVIEW, 'broken'],
    ['approved', w(withPr), null, pr({ decision: 'approved', ci: 'success' }), git(), MERGE, 'wait'],
    ['merged', w({ state: { kind: 'merged', detail: null } }), null, null, null, MERGE, 'done'],
  ];

  it.each(rows)('%s', (id, item, session, p, g, at, mark) => {
    const phase = phaseOf(item, session, p, g);
    expect(phase.id).toBe(id);
    expect(workHeader(item, phase, p).stage).toMatchObject({ at, mark });
  });

  it('says whose move, then the phase label and detail', () => {
    const phase = {
      id: 'ready',
      lamp: 'none',
      label: 'Ready to ship',
      detail: '2 commits',
      section: 'ship',
    } as const;
    expect(workHeader(w(), phase, null).why).toBe('Yours: Ready to ship, 2 commits');
    const waiting = {
      ...phase,
      id: 'working',
      label: 'Claude working',
      detail: '',
      section: 'in_flight',
    } as const;
    expect(workHeader(w(), waiting, null).why).toBe('Waiting on others: Claude working');
  });
});

describe('lineOf (#650)', () => {
  it('gives each mark its state word, none while it waits on others (#665)', () => {
    expect(stateOfStage(stage(TICKET, 'you'))).toBe('needs');
    expect(stateOfStage(stage(REVIEW, 'wait'))).toBeNull();
    expect(stateOfStage(stage(PR, 'broken'))).toBe('failed');
    expect(stateOfStage(stage(DEPLOY, 'done'))).toBe('finished');
    expect(stateOfStage(stage(CLAUDE, 'turn'))).toBe('turn');
    expect(lineOf(stage(CLAUDE, 'turn')).state).toBe('needs');
  });

  it('maps the six stages onto the five stations', () => {
    expect(lineOf(stage(TICKET, 'you'))).toEqual({ at: 'plan', state: 'needs' });
    expect(lineOf(stage(REVIEW, 'wait'))).toEqual({ at: 'review', state: 'working' });
    expect(lineOf(stage(DEPLOY, 'broken'))).toEqual({ at: 'ship', state: 'failed' });
  });

  it('puts a done mark (a done ticket, a merged work item) on Done', () => {
    expect(lineOf(stage(DEPLOY, 'done'))).toEqual({ at: 'done', state: 'merged' });
    expect(lineOf(stage(MERGE, 'done'))).toEqual({ at: 'done', state: 'merged' });
  });
});

describe('decisionMark (#762)', () => {
  it('is amber only for Needs you and Your turn', () => {
    expect(decisionMark({ id: 'asking', section: 'needs_you' })).toBe('you');
    expect(decisionMark({ id: 'replied', section: 'needs_you' })).toBe('turn');
    expect(decisionMark({ id: 'to_review', section: 'to_review' })).toBe('turn');
    expect(decisionMark({ id: 'approved', section: 'ship' })).toBe('wait');
    expect(decisionMark({ id: 'ready', section: 'next_up' })).toBe('wait');
  });
});
