import type { Fact, FactCheckStatus, RunFact, RunStep, RunStepState, WorkflowRunDetail } from '$lib/gen';
import { formatDate, t } from '$lib/i18n/index.svelte';
import { openExternal } from '$lib/ipc/commands';
import { toasts } from '$lib/stores';

import { runDuration } from '../../shell/labels';
import type { Station } from './page';

type Kind = Fact['kind'];
type Of<K extends Kind> = Extract<Fact, { kind: K }>;
export type Reported<K extends Kind> = Omit<RunFact, 'fact'> & { fact: Of<K> };

export const factsOf = <K extends Kind>(facts: readonly RunFact[], kind: K): Reported<K>[] =>
  facts.filter((f): f is Reported<K> => f.fact.kind === kind);

export const lastOf = <K extends Kind>(facts: readonly RunFact[], kind: K): Reported<K> | null =>
  factsOf(facts, kind).at(-1) ?? null;

const CHECK_ORDER: FactCheckStatus[] = ['failed', 'running', 'passed', 'skipped'];

export function checksOf(facts: readonly RunFact[]): Of<'check'>[] {
  const last = new Map<string, Of<'check'>>();
  for (const { fact } of factsOf(facts, 'check')) {
    last.delete(fact.name);
    last.set(fact.name, fact);
  }
  return [...last.values()].sort((a, b) => CHECK_ORDER.indexOf(a.status) - CHECK_ORDER.indexOf(b.status));
}

const SEVERITY = ['high', 'medium', 'low'];
const severityRank = (f: Of<'finding'>): number =>
  f.severity ? SEVERITY.indexOf(f.severity) : SEVERITY.length;

export const decisionsOf = (facts: readonly RunFact[]): Reported<'decision'>[] => factsOf(facts, 'decision');

export const findingsOf = (facts: readonly RunFact[]): Reported<'finding'>[] =>
  factsOf(facts, 'finding').sort(
    (a, b) =>
      Number(a.fact.resolved) - Number(b.fact.resolved) || severityRank(a.fact) - severityRank(b.fact),
  );

export const questionOf = (detail: Pick<WorkflowRunDetail, 'facts'>): Of<'question'> | null =>
  factsOf(detail.facts, 'question')
    .filter((f) => f.source.kind === 'result')
    .at(-1)?.fact ?? null;

export function failureOf(detail: Pick<WorkflowRunDetail, 'facts' | 'steps' | 'error'>): {
  reason: string | null;
  step: string | null;
  details: string | null;
} {
  const returned = factsOf(detail.facts, 'failure')
    .filter((f) => f.source.kind === 'result')
    .at(-1)?.fact;
  return {
    reason: detail.error ?? returned?.reason ?? null,
    step: returned?.step ?? detail.steps.find((s) => s.state === 'failed')?.title ?? null,
    details: returned?.details ?? null,
  };
}

export const lastLines = (text: string, n = 12): string[] => text.trimEnd().split('\n').slice(-n);

export type Line =
  | { kind: 'started'; label: string; model: string | null }
  | { kind: 'finished'; label: string; ms: number | null; result: string | null }
  | { kind: 'command'; command: string; ok: boolean | null }
  | { kind: 'note'; text: string }
  | { kind: 'asked'; text: string };
export interface Entry {
  at: number | null;
  line: Line;
}
export interface Group {
  step: RunStep;
  entries: Entry[];
  open: boolean;
}

export function timelineOf(detail: Pick<WorkflowRunDetail, 'steps' | 'facts'>): Group[] {
  const groups = detail.steps.flatMap((step) => {
    const entries: Entry[] = [];
    for (const a of step.agents) {
      entries.push({ at: a.started_at_ms, line: { kind: 'started', label: a.label, model: a.model } });
      for (const c of a.commands) entries.push({ at: c.at_ms, line: { kind: 'command', ...c } });
      if (a.state === 'done') {
        const ms = a.started_at_ms != null && a.ended_at_ms != null ? a.ended_at_ms - a.started_at_ms : null;
        entries.push({ at: a.ended_at_ms, line: { kind: 'finished', label: a.label, ms, result: a.result } });
      }
    }
    for (const f of detail.facts) {
      if (f.source.kind !== 'agent' || f.source.step !== step.title) continue;
      if (f.fact.kind === 'note') entries.push({ at: f.at_ms, line: { kind: 'note', text: f.fact.text } });
      if (f.fact.kind === 'question')
        entries.push({ at: f.at_ms, line: { kind: 'asked', text: f.fact.text } });
    }
    const newest = entries
      .map((e, i) => ({ e, i }))
      .sort((a, b) => (b.e.at ?? -1) - (a.e.at ?? -1) || b.i - a.i)
      .map((x) => x.e);
    return entries.length ? [{ step, entries: newest, at: newest[0]!.at ?? -1 }] : [];
  });
  return groups
    .sort((a, b) => b.at - a.at)
    .map(({ step, entries }, i) => ({ step, entries, open: i === 0 || step.state === 'running' }));
}

export const STEP_WORD: Record<RunStepState, string> = {
  pending: 'Pending',
  running: 'Working',
  failed: 'Failed',
  stopped: 'Stopped',
  done: 'Done',
};

const hhmm = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' });

export function startedAt(ms: number, now = Date.now()): string {
  const day = (v: number) => new Date(v).toDateString();
  return day(ms) === day(now)
    ? hhmm(ms)
    : `${formatDate(ms, { day: 'numeric', month: 'short' })} ${hhmm(ms)}`;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function stepNotes(stations: readonly Station[], steps: readonly RunStep[]): (string | null)[] {
  return stations.map((s) => {
    if (s.state === 'ahead') return t('Ahead');
    if (s.state !== 'passed') return null;
    const step = steps.find((x) => same(x.title, s.title));
    return step?.started_at_ms != null && step.ended_at_ms != null
      ? `${hhmm(step.started_at_ms)}, ${runDuration(step.ended_at_ms - step.started_at_ms)}`
      : t('Passed');
  });
}

export function openLink(e: Event, url: string): void {
  e.preventDefault();
  openExternal({ url }).catch((err: unknown) => toasts.error(err, t('Opening link failed')));
}
