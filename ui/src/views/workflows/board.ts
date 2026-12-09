// The Workflows run detail's phases (#583); the board itself is Home (#658).
import type { ClaudeRun, ClaudeRunPhase, WorkflowBoardRun } from '$lib/gen';

/** The detail's phases (#583): Claude's when the run's session is in Kelta, else the board's phase with its current agent. */
export function detailPhases(run: WorkflowBoardRun, claude: ClaudeRun | undefined): ClaudeRunPhase[] {
  if (claude?.phases.length) return claude.phases;
  const agents = run.agent ? [{ id: run.agent, label: run.agent, done: run.status != null }] : [];
  return [{ title: run.phase, agents }];
}
