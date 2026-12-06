<script lang="ts">
  // Pane workflow_board (#564): the Workflows view, one Claude Code workflow's runs by phase, read from the
  // script and Claude's run files on each refresh; nothing is stored in Kelta (ARCHITECTURE §7.7).
  import { untrack } from 'svelte';

  import { t } from '$lib/i18n/index.svelte';
  import type { PaneProps } from '$app/registry';
  import type { WorkflowBoard, WorkflowBoardRun } from '$lib/gen';
  import { onUiEvent } from '$lib/ipc/events';
  import { workflowBoard } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { sessions } from '$lib/stores';
  import { Badge, Button, EmptyState, ErrorState, Lamp, Select, Spinner } from '$lib/ui';
  import { relativeTime } from '$lib/ui/format';

  import { openRuns } from '../../shell/nav';
  import { runDuration } from '../../shell/labels';
  import { jumpOutside } from '../inbox/now';
  import { openFromNow, openReview, persistPaneContent } from '../work/nav';
  import { QUIET_MS, REFRESH_MS, cardKey, lanes, outcomeOf, span } from './board';

  let { projectId, paneId, content, visible }: PaneProps<'workflow_board'> = $props();

  // Plain, not state: `load` rewrites it with the workflow core picked, and that must not re-run the effect.
  let chosen: string | null = untrack(() => content.workflow ?? null);
  let board = $state<WorkflowBoard | null>(null);
  /** The first read failed: nothing to show yet. */
  let error = $state<Error | null>(null);
  /** A later refresh failed: the last board stays. */
  let stale = $state<string | null>(null);
  let tick = $state(0);
  let now = $state(Date.now());
  let seq = 0;

  async function load(): Promise<void> {
    const n = ++seq;
    try {
      const b = await workflowBoard({ workflow: chosen });
      if (n !== seq) return;
      board = b;
      // Keep the default core picked, so a busier run elsewhere cannot flip the board on later refreshes.
      chosen = b.workflow;
      error = null;
      stale = null;
      now = Date.now();
    } catch (e) {
      if (n !== seq) return;
      const err = toIpcError('workflow_board', e);
      if (board) stale = err.message;
      else error = err;
    }
  }

  $effect(() => {
    if (!visible) return;
    void tick;
    untrack(() => void load());
    // Re-armed one-shot while visible (no intervals, ARCHITECTURE §13): runs of sessions Kelta did not
    // start fire no hook it sees.
    const timer = setTimeout(() => (tick += 1), REFRESH_MS);
    const off = onUiEvent('workflow.updated', () => (tick += 1));
    return () => {
      clearTimeout(timer);
      off();
    };
  });

  function pick(v: string): void {
    chosen = v;
    tick += 1;
    persistPaneContent(projectId, paneId, { workflow: v });
  }

  const running = $derived(board?.runs.filter((r) => r.status == null).length ?? 0);
  const finished = $derived((board?.runs.length ?? 0) - running);
  const name = $derived(board?.workflow ?? '');
  const sessionOf = (r: WorkflowBoardRun) =>
    sessions.all.find((s) => s.claude?.session_uuid === r.session_uuid);
  const canSession = (r: WorkflowBoardRun) => !!sessionOf(r) || r.session_uuid in sessions.outside;

  function openSession(r: WorkflowBoardRun): void {
    const s = sessionOf(r);
    if (s) void openRuns(s.id);
    else void jumpOutside(r.session_uuid);
  }
</script>

{#if !board && !error}
  <div class="loading"><Spinner size={16} /></div>
{:else if error}
  <ErrorState {error} title={t('Could not read the workflow runs')} onretry={() => (tick += 1)} />
{:else if board && board.workflows.length === 0}
  <EmptyState
    icon="kanban"
    title={t('No workflows')}
    body={t(
      "Kelta reads Claude Code workflows from .claude/workflows/ in a project's repo and from ~/.claude/workflows/.",
    )}
  />
{:else if board}
  <div class="wrap" data-testid="workflow-board">
    <div class="k-toolbar">
      <Select
        label={t('Workflow')}
        value={board.workflow ?? undefined}
        options={board.workflows.map((w) => ({ value: w.name, label: w.name }))}
        onchange={pick}
      />
      <span class="desc" title={board.description}>{board.description}</span>
      <span class="spacer"></span>
      {#if running}<span class="k-num">{t('{n} running', { n: running })}</span>{/if}
      {#if finished}<span class="k-num">{t('{n} finished', { n: finished })}</span>{/if}
    </div>
    {#if !board.declared}
      <p class="notice" data-testid="board-notice">
        {t('{name} declares no phases in its meta. Columns come from the phases its runs report.', { name })}
      </p>
    {/if}
    {#if board.runs.length === 0}
      <p class="notice" data-testid="board-notice">{t('No run of {name} in the last 24 hours.', { name })}</p>
    {/if}
    {#if stale}
      <p class="notice" data-testid="board-notice">{t('Could not refresh: {message}', { message: stale })}</p>
    {/if}
    <div class="board">
      {#each lanes(board) as lane (lane.phase.title)}
        <section
          class="lane"
          role="group"
          aria-label={t('{name} column', { name: lane.phase.title })}
          data-column={lane.phase.title}
        >
          <h3
            class:quiet={!lane.phase.declared}
            title={lane.phase.declared ? lane.phase.detail : t("Not in the workflow's phases")}
          >
            {lane.phase.title} <span class="count k-num">{lane.runs.length}</span>
          </h3>
          <div class="cards">
            {#each lane.runs as r (r.run_id)}
              {@const outcome = outcomeOf(r)}
              {@const title = r.title ?? t('{name} run', { name })}
              <section class="card" aria-label={`${cardKey(r)} ${title}`} data-run={r.run_id}>
                <div class="card-row first">
                  {#if r.project}<span class="proj" title={r.project}><Badge>{r.project}</Badge></span>{/if}
                  <span class="key" title={r.ticket_key ?? r.run_id}>{cardKey(r)}</span>
                  <span class="spacer"></span>
                  {#if outcome}
                    <Badge tone={outcome.tone}>{outcome.label}</Badge>
                  {:else}
                    <Lamp level="working" title={t('Running')} />
                  {/if}
                </div>
                <span class="card-title">{title}</span>
                <div class="card-meta">
                  {#if outcome}
                    <span
                      >{t('ended {age}', {
                        age: relativeTime(r.ended_at_ms ?? r.last_activity_ms, now),
                      })}</span
                    >
                    {#if r.duration_ms != null}<span>· {runDuration(r.duration_ms)}</span>{/if}
                  {:else}
                    {#if r.agent}<span class="agent" title={r.agent}>{r.agent}</span>{/if}
                    <span class="age">
                      {now - r.last_activity_ms >= QUIET_MS
                        ? t('quiet for {age}', { age: span(now - r.last_activity_ms) })
                        : t('started {age}', { age: relativeTime(r.started_at_ms, now) })}
                    </span>
                  {/if}
                </div>
                {#if canSession(r) || (r.ticket && r.project_id) || (r.review && r.project_id)}
                  <div class="card-links">
                    {#if canSession(r)}
                      <Button
                        variant="ghost"
                        size="sm"
                        data-testid="card-session"
                        onclick={() => openSession(r)}
                      >
                        {t('Session')}
                      </Button>
                    {/if}
                    {#if r.ticket && r.project_id}
                      {@const ticket = r.ticket}
                      {@const pid = r.project_id}
                      <Button
                        variant="ghost"
                        size="sm"
                        data-testid="card-ticket"
                        onclick={() => void openFromNow(pid, { kind: 'ticket_detail', ticket })}
                      >
                        {t('Ticket')}
                      </Button>
                    {/if}
                    {#if r.review && r.project_id}
                      {@const review = r.review}
                      {@const pid = r.project_id}
                      <Button
                        variant="ghost"
                        size="sm"
                        data-testid="card-pr"
                        onclick={() => void openReview(pid, { kind: 'review_detail', review })}
                      >
                        {t('PR #{n}', { n: review.number })}
                      </Button>
                    {/if}
                  </div>
                {/if}
              </section>
            {/each}
          </div>
        </section>
      {/each}
    </div>
  </div>
{/if}

<style>
  .loading {
    display: grid;
    place-items: center;
    height: 100%;
  }

  .wrap {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
  }

  .desc {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--k-fg-muted);
  }

  .spacer {
    flex: 1 1 0;
  }

  .notice {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-3);
    font-size: var(--k-font-size-sm);
    color: var(--k-fg-muted);
  }

  /* Lanes are bezel trays on the well, as in the Tickets board. */
  .board {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: var(--k-space-3);
    padding: var(--k-space-3);
    background: var(--k-well);
    overflow: auto;
  }

  .lane {
    flex: 1 0 220px;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-radius: var(--k-radius-sm);
    background: var(--k-bezel);
  }

  .lane h3 {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    margin: 0;
    padding: var(--k-space-3) var(--k-space-3) var(--k-space-2);
    font-size: var(--k-font-size-sm);
    font-weight: var(--k-weight-strong);
    color: var(--k-fg-muted);
  }

  .lane h3.quiet {
    color: var(--k-fg-chrome);
  }

  .cards {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--k-space-2);
    padding: 0 var(--k-space-2) var(--k-space-2);
    overflow: auto;
  }

  .card {
    display: flex;
    flex-direction: column;
    flex: none;
    gap: var(--k-space-2);
    min-width: 0;
    padding: var(--k-space-3);
    border: 1px solid var(--k-border);
    border-radius: var(--k-radius-sm);
    background: var(--k-well);
    color: inherit;
    text-align: left;
  }

  .card-row {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
  }

  /* Fixed to chip height on every card so titles line up across lanes. */
  .card-row.first {
    height: 20px;
  }

  .proj,
  .agent,
  .key {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .proj {
    max-width: 50%;
  }

  /* The badge is an atomic inline-flex box: it must shrink itself for the ellipsis to show. */
  .proj :global(.k-badge) {
    display: block;
    max-width: 100%;
    overflow: hidden;
    line-height: 20px;
    text-overflow: ellipsis;
  }

  .key {
    font-family: var(--k-font-mono);
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
  }

  .card-title {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    overflow-wrap: anywhere;
  }

  .card-meta {
    display: flex;
    gap: var(--k-space-2);
    min-width: 0;
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
  }

  .agent {
    font-family: var(--k-font-mono);
  }

  .age {
    flex: none;
  }

  .card-links {
    display: flex;
    flex-wrap: wrap;
    gap: var(--k-space-1);
  }
</style>
