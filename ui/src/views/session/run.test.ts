import { describe, expect, it } from 'vitest';

import type { Fact, FactSource, RunAgent, RunFact, RunStep } from '$lib/gen';

import type { Station } from './page';
import { checksOf, failureOf, findingsOf, questionOf, stepNotes, timelineOf } from './run';

const AGENT: FactSource = { kind: 'agent', id: 'a', label: 'code', step: 'Code' };
const RESULT: FactSource = { kind: 'result' };
const fact = (fact: Fact, source: FactSource = AGENT, at_ms: number | null = null): RunFact => ({
  source,
  at_ms,
  fact,
});
const check = (name: string, status: 'passed' | 'failed' | 'running' | 'skipped'): Fact => ({
  kind: 'check',
  name,
  status,
  command: null,
  output: null,
});
const finding = (text: string, severity: 'high' | 'medium' | 'low' | null, resolved = false): Fact => ({
  kind: 'finding',
  text,
  severity,
  resolved,
});
const agent = (over: Partial<RunAgent>): RunAgent => ({
  id: 'a',
  label: 'code',
  step: 'Code',
  model: null,
  state: 'done',
  started_at_ms: null,
  ended_at_ms: null,
  tokens: null,
  tool_calls: null,
  doing: null,
  commands: [],
  result: null,
  ...over,
});
const step = (title: string, agents: RunAgent[], over: Partial<RunStep> = {}): RunStep => ({
  title,
  detail: '',
  declared: true,
  state: 'done',
  started_at_ms: null,
  ended_at_ms: null,
  agents,
  ...over,
});

describe('checksOf', () => {
  it('keeps the last fact per name, failed first, then running, passed, skipped, each in reported order', () => {
    const got = checksOf([
      fact(check('lint', 'passed')),
      fact(check('unit', 'failed')),
      fact(check('e2e', 'skipped')),
      fact(check('build', 'running')),
      fact(check('lint', 'failed')),
      fact(check('docs', 'passed')),
      fact(check('unit', 'passed')),
    ]);
    expect(got.map((c) => `${c.name}:${c.status}`)).toEqual([
      'lint:failed',
      'build:running',
      'docs:passed',
      'unit:passed',
      'e2e:skipped',
    ]);
  });
});

describe('findingsOf', () => {
  it('lists open findings first by severity, then resolved ones', () => {
    const got = findingsOf([
      fact(finding('r-high', 'high', true)),
      fact(finding('none', null)),
      fact(finding('low', 'low')),
      fact(finding('high', 'high')),
      fact(finding('medium', 'medium')),
    ]);
    expect(got.map((f) => f.fact.text)).toEqual(['high', 'medium', 'low', 'none', 'r-high']);
  });
});

describe('questionOf', () => {
  const ask = (text: string): Fact => ({ kind: 'question', text, options: ['a'] });
  it('takes the last question of the return value only', () => {
    const facts = [fact(ask('first'), RESULT), fact(ask('last'), RESULT), fact(ask('mid-run'), AGENT)];
    expect(questionOf({ facts })?.text).toBe('last');
  });
  it('is null when only agents asked', () => {
    expect(questionOf({ facts: [fact(ask('mid-run'))] })).toBeNull();
  });
});

describe('failureOf', () => {
  const failure = (reason: string, over: Partial<Extract<Fact, { kind: 'failure' }>> = {}): RunFact =>
    fact({ kind: 'failure', reason, step: null, details: null, ...over }, RESULT);
  const base = { steps: [step('Code', [], { state: 'failed' })], error: null };

  it('prefers the record error, else the last returned failure', () => {
    const facts = [failure('first'), failure('second', { details: 'log' })];
    expect(failureOf({ ...base, facts, error: 'boom' }).reason).toBe('boom');
    expect(failureOf({ ...base, facts })).toEqual({ reason: 'second', step: 'Code', details: 'log' });
  });
  it('names the failure step before the failed one, and ignores agent failures', () => {
    const named = failure('x', { step: 'Review' });
    expect(failureOf({ ...base, facts: [named] }).step).toBe('Review');
    expect(
      failureOf({ ...base, facts: [fact({ kind: 'failure', reason: 'agent', step: null, details: null })] }),
    ).toEqual({ reason: null, step: 'Code', details: null });
  });
});

describe('timelineOf', () => {
  it('groups by step, the most recent first, newest entry first, entries without a time last', () => {
    const groups = timelineOf({
      steps: [
        step('Triage', [
          agent({ id: 't', label: 'triage', step: 'Triage', started_at_ms: 10, ended_at_ms: 20 }),
        ]),
        step('Code', [
          agent({
            started_at_ms: 100,
            ended_at_ms: 400,
            commands: [
              { command: 'cargo test', ok: true, at_ms: 300 },
              { command: 'no time', ok: null, at_ms: null },
            ],
          }),
        ]),
        step('Review', []),
      ],
      facts: [fact({ kind: 'note', text: 'hello' }, AGENT, 200)],
    });
    expect(groups.map((g) => g.step.title)).toEqual(['Code', 'Triage']);
    expect(groups.map((g) => g.open)).toEqual([true, false]);
    expect(groups[0]!.entries.map((e) => e.line.kind)).toEqual([
      'finished',
      'command',
      'note',
      'started',
      'command',
    ]);
    expect(groups[0]!.entries.map((e) => e.at)).toEqual([400, 300, 200, 100, null]);
  });

  it('keeps the running step open', () => {
    const groups = timelineOf({
      steps: [
        step('Code', [agent({ state: 'running', started_at_ms: 5 })], { state: 'running' }),
        step('Review', [agent({ id: 'r', step: 'Review', started_at_ms: 9, ended_at_ms: 10 })]),
      ],
      facts: [],
    });
    expect(groups.map((g) => [g.step.title, g.open])).toEqual([
      ['Review', true],
      ['Code', true],
    ]);
  });
});

describe('stepNotes', () => {
  const station = (title: string, state: Station['state']): Station => ({ title, state });
  it('gives passed stations their time and duration, ahead ones Ahead, the others nothing', () => {
    const steps = [
      step('Triage', [], {
        started_at_ms: Date.UTC(2026, 0, 1, 10),
        ended_at_ms: Date.UTC(2026, 0, 1, 10, 2, 5),
      }),
    ];
    const got = stepNotes(
      [
        station('triage', 'passed'),
        station('Spec', 'passed'),
        station('Code', 'now'),
        station('PR', 'ahead'),
      ],
      steps,
    );
    expect(got[0]).toMatch(/, 2m 5s$/);
    expect(got.slice(1)).toEqual(['Passed', null, 'Ahead']);
  });
});
