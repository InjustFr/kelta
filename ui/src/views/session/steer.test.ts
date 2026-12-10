import { describe, expect, it } from 'vitest';

import type {
  Fact,
  RunAgent,
  RunFact,
  RunOutcome,
  RunStep,
  WorkflowRecentRun,
  WorkflowRunDetail,
} from '$lib/gen';

import {
  cap,
  controlsOf,
  defaultFrom,
  fixFeedback,
  FEEDBACK_MAX,
  instruction,
  redirectFeedback,
  successorOf,
  stepsOf,
} from './steer';

const agent = (step: string): RunAgent => ({
  id: step,
  label: step,
  step,
  model: null,
  state: 'done',
  started_at_ms: 1,
  ended_at_ms: 2,
  tokens: null,
  tool_calls: null,
  doing: null,
  commands: [],
  result: null,
});
const step = (title: string, over: Partial<RunStep> = {}, agents = true): RunStep => ({
  title,
  detail: '',
  declared: true,
  state: 'done',
  started_at_ms: null,
  ended_at_ms: null,
  agents: agents ? [agent(title)] : [],
  ...over,
});
const fact = (f: Fact, kind: 'agent' | 'result' = 'result'): RunFact => ({
  source: kind === 'result' ? { kind: 'result' } : { kind: 'agent', id: 'a', label: 'a', step: 'Code' },
  at_ms: null,
  fact: f,
});
const run = (outcome: RunOutcome, status: string | null = null): WorkflowRecentRun => ({
  workflow: 'ticket-pass',
  phases: [],
  run_id: 'wf_1',
  session_uuid: 'uuid-1',
  phase: 'Code',
  agent: null,
  started_at_ms: 1000,
  last_activity_ms: 1000,
  ended_at_ms: null,
  duration_ms: null,
  status,
  outcome,
  error: null,
  ticket_key: null,
  title: null,
  project: null,
  project_id: null,
  pr: null,
  ticket: null,
  review: null,
});
const detail = (
  over: Partial<WorkflowRunDetail> = {},
  outcome: RunOutcome = 'failed',
): WorkflowRunDetail => ({
  run: run(outcome),
  args: null,
  steps: [step('Triage'), step('Code', { state: 'failed' }), step('PR', {}, false)],
  facts: [],
  ignored_facts: 0,
  result: null,
  logs: [],
  error: null,
  total_tokens: null,
  total_tool_calls: null,
  duration_ms: null,
  changed: null,
  script: '/s/ticket-pass-wf_1.js',
  steerable: true,
  ...over,
});

describe('controlsOf', () => {
  const cases: [RunOutcome, string | null, string[], string[]][] = [
    ['running', null, ['pause', 'redirect'], ['pause']],
    ['stopped', 'killed', ['continue', 'redirect'], ['continue']],
    ['failed', 'failed', ['continue', 'fix', 'redirect'], ['continue']],
    ['failed', 'completed', ['fix', 'redirect'], []],
    ['needs_you', 'completed', ['fix', 'redirect'], []],
    ['done', 'completed', [], []],
  ];
  it.each(cases)('%s (%s)', (outcome, status, steerable, plain) => {
    expect(controlsOf(run(outcome, status), { steerable: true })).toEqual(steerable);
    expect(controlsOf(run(outcome, status), { steerable: false })).toEqual(plain);
  });
});

describe('instruction', () => {
  const r = run('failed');
  it('words the three instructions', () => {
    const d = detail();
    expect(instruction('pause', r, d)).toBe(
      'Kelta steering, run wf_1: pause it. Stop the background workflow task of run wf_1 now (agents still working are cancelled). Do not resume it or start another run until asked.',
    );
    expect(instruction('continue', r, d)).toBe(
      'Kelta steering, run wf_1: continue it. Call Workflow with scriptPath "/s/ticket-pass-wf_1.js", resumeFromRunId "wf_1" and the same args it was launched with. Then wait for it like the first run.',
    );
    expect(instruction('fix', r, d, { at: 7, from: 'Code', feedback: 'f' })).toBe(
      'Kelta steering, run wf_1: fix it. If it is still running, stop its background task first. Then call Workflow with scriptPath "/s/ticket-pass-wf_1.js", resumeFromRunId "wf_1" and the same args it was launched with, with "steer" set to {"at":7,"from":"Code","feedback":"f"}. Then wait for it like the first run.',
    );
    expect(instruction('redirect', r, d, { at: 7, from: 'Code', feedback: 'f' })).toContain('redirect it.');
  });

  it('names the script it ran when Kelta has no copy', () => {
    expect(instruction('continue', r, detail({ script: null }))).toContain(
      'Call Workflow with the scriptPath it ran, resumeFromRunId "wf_1"',
    );
  });

  it('keeps a hostile note on one line that parses back', () => {
    const feedback = 'say "hi"\\ now\nline two 🎉 עברית\r\ttab';
    const text = instruction('redirect', r, detail(), { at: 1, from: 'Code', feedback });
    expect(text).not.toMatch(/[\r\n]/);
    const json = text.slice(text.indexOf('{"at"'), text.lastIndexOf('}') + 1);
    expect(JSON.parse(json)).toEqual({ at: 1, from: 'Code', feedback });
  });

  it('caps the feedback at 6000 characters', () => {
    const text = instruction('fix', r, detail(), { at: 1, from: 'Code', feedback: 'x'.repeat(9000) });
    const json = text.slice(text.indexOf('{"at"'), text.lastIndexOf('}') + 1);
    expect(JSON.parse(json).feedback).toHaveLength(FEEDBACK_MAX);
  });
});

describe('fixFeedback', () => {
  it('lists the failure, failed checks, open findings high first, and the open question', () => {
    const d = detail({
      error: 'gate red',
      facts: [
        fact({ kind: 'failure', reason: 'gate red', step: 'Code', details: 'two tests' }),
        fact({ kind: 'check', name: 'unit', status: 'failed', command: 'cargo test', output: null }, 'agent'),
        fact({ kind: 'check', name: 'lint', status: 'passed', command: null, output: null }, 'agent'),
        fact({ kind: 'check', name: 'e2e', status: 'failed', command: null, output: null }, 'agent'),
        fact({ kind: 'finding', text: 'minor', severity: 'low', resolved: false }, 'agent'),
        fact({ kind: 'finding', text: 'gone', severity: 'high', resolved: true }, 'agent'),
        fact({ kind: 'finding', text: 'major', severity: 'high', resolved: false }, 'agent'),
        fact({ kind: 'question', text: 'Ship?', options: ['Ship', 'Wait'] }),
      ],
    });
    expect(fixFeedback(d)).toBe(
      [
        'The previous attempt failed at step "Code".',
        'Reason: gate red',
        'Details: two tests',
        'Failing checks: unit (`cargo test`), e2e',
        'Open findings:',
        '- [high] major',
        '- [low] minor',
        'Open question: Ship? Options: Ship, Wait. Nobody answered it: pick the option that best fits the subject and report it as a decision.',
        'Fix these, then carry on.',
      ].join('\n'),
    );
  });

  it('says a run stopped on a question, and leaves empty parts out', () => {
    const d = detail({ facts: [fact({ kind: 'question', text: 'Which?', options: [] })] }, 'needs_you');
    d.steps = [step('Code', { state: 'done' })];
    expect(fixFeedback(d)).toBe(
      'The previous attempt stopped on a question.\nOpen question: Which? Nobody answered it: decide what best fits the subject and report it as a decision.\nFix these, then carry on.',
    );
  });

  it('caps long feedback with an ellipsis, dropping the least important findings', () => {
    const facts = Array.from({ length: 500 }, (_, i) =>
      fact(
        {
          kind: 'finding',
          text: `finding ${i} ${'y'.repeat(40)}`,
          severity: i === 499 ? 'high' : 'low',
          resolved: false,
        },
        'agent',
      ),
    );
    const got = fixFeedback(detail({ facts }));
    expect(got).toHaveLength(FEEDBACK_MAX);
    expect(got.endsWith('…')).toBe(true);
    expect(got).toContain('- [high] finding 499');
  });
});

describe('redirectFeedback', () => {
  it('mentions the ticket only when it was updated', () => {
    expect(redirectFeedback(' use X ', false)).toBe('The user redirected the run: use X');
    expect(redirectFeedback('use X', true)).toBe(
      'The user redirected the run: use X The ticket description now ends with this note.',
    );
  });
});

describe('defaultFrom', () => {
  const steps = [
    step('Triage'),
    step('Code', { state: 'running' }),
    step('Review', { state: 'pending' }, false),
    step('Other', { state: 'done' }),
  ];
  it('fix starts at the failed step, else the last started step, else the first', () => {
    const failure = fact({ kind: 'failure', reason: 'r', step: 'Triage', details: null });
    expect(defaultFrom('fix', detail({ steps, facts: [failure] }))).toBe('Triage');
    expect(defaultFrom('fix', detail({ steps }))).toBe('Code');
    expect(defaultFrom('fix', detail({ steps: [step('A', {}, false), step('B', {}, false)] }))).toBe('A');
    expect(defaultFrom('fix', detail({ steps: [] }))).toBe('');
  });
  it('redirect follows the outcome', () => {
    const at = (outcome: RunOutcome, over: Partial<WorkflowRunDetail> = {}) =>
      defaultFrom('redirect', detail({ steps, ...over }, outcome));
    expect(at('running')).toBe('Code');
    expect(
      at('stopped', {
        steps: [step('Triage'), step('Code', { state: 'stopped' }), step('Review', {}, false)],
      }),
    ).toBe('Code');
    expect(
      at('failed', { facts: [fact({ kind: 'failure', reason: 'r', step: 'Triage', details: null })] }),
    ).toBe('Triage');
    expect(at('needs_you')).toBe('Code');
  });
  it('never offers Other', () => {
    expect(stepsOf(detail({ steps }))).toEqual(['Triage', 'Code', 'Review']);
    expect(defaultFrom('redirect', detail({ steps: [step('Other')] }, 'running'))).toBe('');
  });
});

describe('successorOf', () => {
  const pending = {
    run_id: 'wf_1',
    session_uuid: 'uuid-1',
    workflow: 'ticket-pass',
    ticket_key: null,
    at: 10_000,
  };
  const other = (over: Partial<WorkflowRecentRun>) => ({ ...run('running'), run_id: 'wf_2', ...over });
  it('matches the same session and workflow started after the press, not other runs', () => {
    const runs = [
      run('failed'),
      other({ run_id: 'wf_old', started_at_ms: 4_000 }),
      other({ run_id: 'wf_s', session_uuid: 'uuid-2', started_at_ms: 11_000 }),
      other({ run_id: 'wf_w', workflow: 'other', started_at_ms: 11_000 }),
      other({ run_id: 'wf_new', started_at_ms: 12_000 }),
      other({ run_id: 'wf_edge', started_at_ms: 5_000 }),
    ];
    expect(successorOf(runs, pending)?.run_id).toBe('wf_new');
    expect(successorOf(runs.slice(0, 5), pending)?.run_id).toBe('wf_new');
    expect(
      successorOf(
        runs.filter((r) => r.run_id !== 'wf_new' && r.run_id !== 'wf_edge'),
        pending,
      ),
    ).toBeNull();
    expect(successorOf([run('failed')], pending)).toBeNull();
  });
  it('does not take a run of another ticket as the successor', () => {
    const ticketed = { ...pending, ticket_key: 'InjustFr/kelta#1' };
    const runs = [
      other({ run_id: 'wf_other', ticket_key: 'InjustFr/kelta#2', started_at_ms: 12_000 }),
      other({ run_id: 'wf_same', ticket_key: 'InjustFr/kelta#1', started_at_ms: 11_000 }),
    ];
    expect(successorOf(runs, ticketed)?.run_id).toBe('wf_same');
    expect(successorOf(runs.slice(0, 1), ticketed)).toBeNull();
  });
});

describe('cap', () => {
  it('keeps short text and cuts long text with an ellipsis', () => {
    expect(cap('abc', 5)).toBe('abc');
    expect(cap('abcdef', 5)).toBe('abcd…');
  });
});
