import type { WorkflowRecentRun, WorkflowRunDetail } from '$lib/gen';

import { checksOf, failureOf, findingsOf, questionOf } from './run';

export type Control = 'pause' | 'continue' | 'fix' | 'redirect';

export interface Steer {
  at: number;
  from: string;
  feedback: string;
}

export interface PendingSteer {
  run_id: string;
  session_uuid: string;
  workflow: string;
  ticket_key: string | null;
  control: Control;
  at: number;
  since: number;
  from: string | null;
  copy: boolean;
}

type RunLike = Pick<WorkflowRecentRun, 'run_id' | 'outcome' | 'status'>;

export const FEEDBACK_MAX = 6000;
export const NOTE_MAX = 2000;
export const PENDING_MS = 120_000;
const OTHER = 'Other';
const SLACK_MS = 5000;

export const cap = (text: string, max = FEEDBACK_MAX): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export function controlsOf(
  run: Pick<RunLike, 'outcome' | 'status'>,
  detail: Pick<WorkflowRunDetail, 'steerable'>,
): Control[] {
  const s = detail.steerable;
  switch (run.outcome) {
    case 'running':
      return s ? ['pause', 'redirect'] : ['pause'];
    case 'stopped':
      return s ? ['continue', 'redirect'] : ['continue'];
    case 'failed':
      if (run.status === 'completed') return s ? ['fix', 'redirect'] : [];
      return s ? ['continue', 'fix', 'redirect'] : ['continue'];
    case 'needs_you':
      return s ? ['fix', 'redirect'] : [];
    default:
      return [];
  }
}

export const stepsOf = (detail: Pick<WorkflowRunDetail, 'steps'>): string[] =>
  detail.steps.map((s) => s.title).filter((title) => title !== OTHER);

export function defaultFrom(kind: 'fix' | 'redirect', detail: WorkflowRunDetail): string {
  const titles = stepsOf(detail);
  const known = (title: string | null | undefined) => (title && titles.includes(title) ? title : null);
  const failed = known(failureOf(detail).step);
  const started = known(detail.steps.findLast((s) => s.title !== OTHER && s.agents.length > 0)?.title);
  const inStep = (pick: (s: WorkflowRunDetail['steps'][number]) => boolean) =>
    known(detail.steps.find((s) => s.title !== OTHER && pick(s))?.title);
  const redirect = {
    running: inStep((s) => s.state === 'running'),
    stopped: inStep((s) => s.state !== 'done'),
    failed,
    needs_you: started,
    done: null,
  }[detail.run.outcome];
  return ((kind === 'fix' ? failed : redirect) ?? started ?? titles[0]) || '';
}

export function fixFeedback(detail: WorkflowRunDetail): string {
  const failure = failureOf(detail);
  const question = questionOf(detail);
  const checks = checksOf(detail.facts).filter((c) => c.status === 'failed');
  const findings = findingsOf(detail.facts).filter((f) => !f.fact.resolved);
  const lines = [
    failure.step
      ? `The previous attempt failed at step "${failure.step}".`
      : failure.reason || !question
        ? 'The previous attempt failed.'
        : 'The previous attempt stopped on a question.',
    failure.reason && `Reason: ${failure.reason}`,
    failure.details && `Details: ${failure.details}`,
    checks.length &&
      `Failing checks: ${checks.map((c) => (c.command ? `${c.name} (\`${c.command}\`)` : c.name)).join(', ')}`,
    findings.length && 'Open findings:',
    ...findings.map((f) => `- ${f.fact.severity ? `[${f.fact.severity}] ` : ''}${f.fact.text}`),
    question &&
      `Open question: ${question.text}${question.options.length ? ` Options: ${question.options.join(', ')}.` : ''} Nobody answered it: ${question.options.length ? 'pick the option that best fits' : 'decide what best fits'} the subject and report it as a decision.`,
    'Fix these, then carry on.',
  ];
  return cap(lines.filter(Boolean).join('\n'));
}

export const redirectFeedback = (note: string, appended: boolean): string =>
  cap(
    `The user redirected the run: ${note.trim()}${appended ? ' The ticket description now ends with this note.' : ''}`,
  );

export function instruction(
  kind: Control,
  run: Pick<RunLike, 'run_id'>,
  detail: Pick<WorkflowRunDetail, 'script'>,
  steer?: Steer,
): string {
  const id = run.run_id;
  const head = `Kelta steering, run ${id}:`;
  const script = detail.script ? `scriptPath "${detail.script}"` : 'the scriptPath it ran';
  const workflow = `Workflow with ${script}, resumeFromRunId "${id}" and the same args it was launched with`;
  const wait = 'Then wait for it like the first run.';
  if (kind === 'pause')
    return `${head} pause it. Stop the background workflow task of run ${id} now (agents still working are cancelled). Do not resume it or start another run until asked.`;
  if (kind === 'continue' || !steer) return `${head} continue it. Call ${workflow}. ${wait}`;
  const arg = JSON.stringify({ at: steer.at, from: steer.from, feedback: cap(steer.feedback) });
  return `${head} ${kind === 'fix' ? 'fix' : 'redirect'} it. If it is still running, stop its background task first. Then call ${workflow}, with "steer" set to ${arg}. ${wait}`;
}

export const successorOf = (
  runs: readonly WorkflowRecentRun[],
  p: Pick<PendingSteer, 'run_id' | 'session_uuid' | 'workflow' | 'ticket_key' | 'at'>,
): WorkflowRecentRun | null =>
  runs
    .filter(
      (r) =>
        r.session_uuid === p.session_uuid &&
        r.workflow === p.workflow &&
        (p.ticket_key === null || r.ticket_key === p.ticket_key) &&
        r.run_id !== p.run_id &&
        r.started_at_ms >= p.at - SLACK_MS,
    )
    .sort((a, b) => b.started_at_ms - a.started_at_ms)[0] ?? null;
