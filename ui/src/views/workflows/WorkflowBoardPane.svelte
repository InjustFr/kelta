<script lang="ts">
  // Pane workflow_board (#564, #577): the Workflows view, one Claude Code workflow's runs, one line each across its phases, read from the
  // script and Claude's run files on each refresh; nothing is stored in Kelta (ARCHITECTURE §7.7).
  import { untrack } from 'svelte';

  import { t } from '$lib/i18n/index.svelte';
  import type { PaneProps } from '$app/registry';
  import type { WorkflowBoard, WorkflowBoardRun } from '$lib/gen';
  import { onUiEvent } from '$lib/ipc/events';
  import { openExternal, trackerGet, workflowBoard } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { projects, sessions, settings, toasts, ui } from '$lib/stores';
  import { resolveProjectColor } from '$lib/theme';
  import { Badge, Button, EmptyState, ErrorState, Select, Spinner, StateIcon } from '$lib/ui';
  import { relativeTime } from '$lib/ui/format';

  import { openRuns } from '../../shell/nav';
  import { jumpOutside } from '../inbox/now';
  import { openFromNow, persistPaneContent } from '../work/nav';
  import { FINISHED_SHOWN, REFRESH_MS, cardKey, groups, span, stations } from './board';

  let { projectId, paneId, content, visible, focused }: PaneProps<'workflow_board'> = $props();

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
  const name = $derived(board?.workflow ?? '');
  const sessionOf = (r: WorkflowBoardRun) =>
    sessions.all.find((s) => s.claude?.session_uuid === r.session_uuid);
  const canSession = (r: WorkflowBoardRun) => !!sessionOf(r) || r.session_uuid in sessions.outside;

  function openSession(r: WorkflowBoardRun): void {
    const s = sessionOf(r);
    if (s) void openRuns(s.id);
    else void jumpOutside(r.session_uuid);
  }

  let root = $state<HTMLElement | null>(null);
  let sel = $state<string | null>(null);
  let allFinished = $state(false);
  const g = $derived(board ? groups(board, sessions.all, now) : { progress: [], finished: [] });
  const shownFinished = $derived(allFinished ? g.finished : g.finished.slice(0, FINISHED_SHOWN));
  const order = $derived([...g.progress, ...shownFinished]);
  const cur = $derived(order.find((p) => p.run.run_id === sel) ?? order[0] ?? null);
  // A string: the scroll effect re-runs when the selection changes, not on every refresh that rebuilds `cur`.
  const curId = $derived(cur?.run.run_id);
  const desc = $derived(board?.description ?? '');
  const color = (r: WorkflowBoardRun) =>
    resolveProjectColor(r.project_id ? projects.byId(r.project_id)?.color : null) ?? 'var(--k-line-strong)';

  // The pane takes the keys on open, as the Queue does (InboxPane.svelte:551-553).
  $effect(() => {
    if (focused && root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
  });
  $effect(() => {
    if (curId) root?.querySelector(`[data-run="${curId}"]`)?.scrollIntoView?.({ block: 'nearest' });
  });
  // The view header names the workflow (#577); Shell reads it while this view shows.
  $effect(() => {
    if (!visible || !name) return;
    ui.workflowHeader = { name, description: desc };
    return () => (ui.workflowHeader = null);
  });

  function step(d: 1 | -1): void {
    const at = cur ? order.indexOf(cur) : -1;
    const next = order[Math.min(order.length - 1, Math.max(0, at + d))];
    if (next) sel = next.run.run_id;
  }

  /** `o` (#577): Kelta's ticket view with the tracker views on, else the tracker's page. */
  function openTicket(r: WorkflowBoardRun): void {
    const { ticket, project_id: pid } = r;
    if (!ticket) return;
    if (settings.trackerViews && pid) void openFromNow(pid, { kind: 'ticket_detail', ticket });
    else
      trackerGet({ ticket })
        .then((d) => openExternal({ url: d.ticket.url }))
        .catch((err) => toasts.error(err, t('Open in browser')));
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
    // A button that is not a run row (the "n more" one) keeps its own Enter.
    if (e.target instanceof HTMLButtonElement && !e.target.dataset.run) return;
    if (e.metaKey || e.ctrlKey || e.altKey || !cur) return;
    const r = cur.run;
    if (e.key === 'j' || e.key === 'ArrowDown') step(1);
    else if (e.key === 'k' || e.key === 'ArrowUp') step(-1);
    else if (e.key === 'Enter') {
      if (canSession(r)) openSession(r);
    } else if (e.key === 'o') openTicket(r);
    else return;
    e.preventDefault();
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
  {@const phases = board.phases}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="wrap"
    data-testid="workflow-board"
    bind:this={root}
    tabindex="0"
    role="group"
    aria-label={name}
    {onkeydown}
  >
    <div class="k-toolbar">
      <Select
        label={t('Workflow')}
        value={board.workflow ?? undefined}
        options={board.workflows.map((w) => ({ value: w.name, label: w.name }))}
        onchange={pick}
      />
    </div>
    {#if !board.declared}
      <p class="notice" data-testid="board-notice">
        {t('{name} declares no phases in its meta. Stations come from the phases its runs report.', { name })}
      </p>
    {/if}
    {#if board.runs.length === 0}
      <p class="notice" data-testid="board-notice">{t('No run of {name} in the last 24 hours.', { name })}</p>
    {/if}
    {#if stale}
      <p class="notice" data-testid="board-notice">{t('Could not refresh: {message}', { message: stale })}</p>
    {/if}
    <div class="scroll" style:--n={phases.length}>
      <div class="grid">
        <div class="row stations">
          <span class="left"></span>
          {#each phases as p (p.title)}
            <span
              class="station"
              class:undeclared={!p.declared}
              data-station={p.title}
              title={p.declared ? p.detail : t('Not in meta.phases')}>{p.title}</span
            >
          {/each}
          <span class="when"></span>
        </div>
        {#each [{ id: 'progress', label: t('In progress'), runs: g.progress, total: g.progress.length }, { id: 'finished', label: t('Finished'), runs: shownFinished, total: g.finished.length }] as grp (grp.id)}
          {#if grp.total}
            <section aria-label={grp.label} data-group={grp.id}>
              <h3 class="group-head">{grp.label} <span class="k-num">{grp.total}</span></h3>
              {#each grp.runs as { run: r, state } (r.run_id)}
                {@const title = r.title ?? t('{name} run', { name })}
                {@const track = stations(r, phases)}
                <button
                  type="button"
                  tabindex="-1"
                  class="row run"
                  class:selected={cur?.run === r}
                  class:no-session={!canSession(r)}
                  aria-current={cur?.run === r ? 'true' : undefined}
                  data-run={r.run_id}
                  data-state={state}
                  style:--project-color={color(r)}
                  onclick={() => {
                    sel = r.run_id;
                    if (canSession(r)) openSession(r);
                  }}
                >
                  <span class="left">
                    <StateIcon {state} />
                    <span class="key" title={r.ticket_key ?? r.run_id}>{cardKey(r)}</span>
                    <span class="title" {title}>{title}</span>
                    {#if r.project}<span class="proj" title={r.project}><Badge>{r.project}</Badge></span>{/if}
                  </span>
                  {#each track as s, i (i)}
                    <span class="st {s}" class:first={i === 0} class:last={i === track.length - 1}>
                      {#if s === 'current'}<StateIcon {state} size={14} /><span class="k-visually-hidden"
                          >{r.phase}</span
                        >{:else if s === 'passed'}<i class="dot" aria-hidden="true"></i>{/if}
                    </span>
                  {/each}
                  <span class="when k-num">
                    {r.status == null
                      ? span(now - r.started_at_ms)
                      : relativeTime(r.ended_at_ms ?? r.last_activity_ms, now)}
                  </span>
                </button>
              {/each}
              {#if grp.id === 'finished' && !allFinished && g.finished.length > FINISHED_SHOWN}
                <Button
                  variant="ghost"
                  size="sm"
                  data-testid="finished-more"
                  onclick={() => {
                    allFinished = true;
                    // The button goes away: keep the keys on the pane.
                    root?.focus({ preventScroll: true });
                  }}
                >
                  {t('{n} more', { n: g.finished.length - FINISHED_SHOWN })}
                </Button>
              {/if}
            </section>
          {/if}
        {/each}
      </div>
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

  .notice {
    margin: 0;
    padding: var(--k-space-2) var(--k-space-3);
    font-size: var(--k-font-size-sm);
    color: var(--k-fg-muted);
  }
  .wrap:focus {
    outline: none;
  }

  .wrap:focus-visible {
    box-shadow: inset 0 0 0 1px var(--k-focus);
  }

  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
  }

  .grid {
    min-width: calc(320px + var(--n) * 96px + 88px);
  }

  .row {
    display: grid;
    grid-template-columns: 320px repeat(var(--n), minmax(96px, 1fr)) 88px;
    align-items: center;
    height: 36px;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
  }

  .stations {
    position: sticky;
    top: 0;
    z-index: 2;
    background: var(--k-bg);
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
  }

  .station {
    text-align: center;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding: 0 var(--k-space-1);
  }

  .station.undeclared {
    text-decoration: underline dashed;
    color: var(--k-fg-chrome);
  }

  .left {
    position: sticky;
    left: 0;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
    min-width: 0;
    height: 100%;
    padding: 0 var(--k-space-3);
    background: var(--k-bg);
  }

  .run {
    cursor: pointer;
  }

  .run.no-session {
    cursor: default;
  }

  .run:hover,
  .run:hover .left {
    background: var(--k-bg-hover);
  }

  .run.selected,
  .run.selected .left {
    background: var(--k-bg-selected-row);
  }

  .run.selected .left {
    box-shadow: inset 2px 0 0 var(--k-accent);
  }

  .group-head {
    position: sticky;
    left: 0;
    width: max-content;
    margin: 0;
    padding: var(--k-space-3) var(--k-space-3) var(--k-space-1);
    font-size: var(--k-font-size-sm);
    font-weight: var(--k-weight-strong);
    color: var(--k-fg-muted);
  }

  .key {
    flex: none;
    font-family: var(--k-font-mono);
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
  }

  .title,
  .proj {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .title {
    flex: 1 1 auto;
  }

  .proj {
    flex: 0 1 auto;
    max-width: 40%;
  }

  /* The badge is an atomic inline-flex box: it must shrink itself for the ellipsis to show. */
  .proj :global(.k-badge) {
    display: block;
    max-width: 100%;
    overflow: hidden;
    line-height: 20px;
    text-overflow: ellipsis;
  }

  .st {
    position: relative;
    display: grid;
    place-items: center;
    height: 100%;
  }

  .st::before,
  .st::after {
    content: '';
    position: absolute;
    top: 50%;
    width: 50%;
    border-top: 1px dashed var(--k-line-strong);
  }

  .st::before {
    left: 0;
  }

  .st::after {
    right: 0;
  }

  .st.first::before,
  .st.last::after {
    display: none;
  }

  .st.passed::before,
  .st.passed::after,
  .st.current::before {
    border-top: 2px solid var(--project-color);
  }

  .dot {
    position: relative;
    z-index: 1;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--project-color);
  }

  .st :global(.k-state) {
    position: relative;
    z-index: 1;
    padding: 1px;
    border-radius: 50%;
    background: var(--k-bg);
  }

  .when {
    padding-right: var(--k-space-3);
    text-align: right;
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
    white-space: nowrap;
  }
</style>
