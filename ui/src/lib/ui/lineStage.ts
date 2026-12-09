// The line track's stations (#650): one mapping from a phase to Plan, Build, Review, Ship, Done, for
// workflow phases (board.ts, ticket-pass titles) and work phases (stage.ts PhaseIds).
export const LINE_STAGES = ['plan', 'build', 'review', 'ship', 'done'] as const;
export type LineStage = (typeof LINE_STAGES)[number];
export type LineState = 'working' | 'needs' | 'failed' | 'merged' | 'released' | 'paused' | 'ended';

const BY_PHASE: Record<string, LineStage> = {
  triage: 'plan',
  spec: 'plan',
  plan: 'plan',
  build: 'build',
  code: 'build',
  gate: 'build',
  review: 'review',
  pr: 'review',
  ci: 'review',
  ship: 'ship',
  merge: 'ship',
  deploy: 'ship',
  release: 'ship',
  approved: 'ship',
  ready_to_merge: 'ship',
  done: 'done',
  merged: 'done',
  released: 'done',
  finished: 'done',
};

/** A phase's station; any other phase (or a plain session, no phase) sits in Build, Review once it has a PR. */
export function lineStage(phase: string | null | undefined, pr = false): LineStage {
  return BY_PHASE[phase?.trim().toLowerCase() ?? ''] ?? (pr ? 'review' : 'build');
}
