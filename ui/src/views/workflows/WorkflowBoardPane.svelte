<script lang="ts">
  // Pane workflow_board (#564, #577, #627): the Workflows view, a board of one Claude Code workflow's runs, a column per phase and a card per run, read from the
  // script and Claude's run files on each refresh; nothing is stored in Kelta (ARCHITECTURE §7.7).
  import { onDestroy, untrack } from 'svelte';

  import { t } from '$lib/i18n/index.svelte';
  import type { PaneProps } from '$app/registry';
  import type { WorkflowBoard, WorkflowBoardRun } from '$lib/gen';
  import { onUiEvent } from '$lib/ipc/events';
  import { openExternal, reviewGet, trackerGet, workflowBoard } from '$lib/ipc/commands';
  import { toIpcError } from '$lib/ipc/transport';
  import { GLOBAL, projects, sessions, settings, toasts, ui, workflowRuns } from '$lib/stores';
  import { REFRESH_MS } from '$lib/stores/workflowRuns.svelte';
  import { resolveProjectColor } from '$lib/theme';
  import { reasonOfRun } from '$lib/state';
  import { DURATION, EmptyState, ErrorState, Icon, Spinner, StateIcon, glide, movePair } from '$lib/ui';
  import { relativeTime } from '$lib/ui/format';

  import { navStep } from '../../shell/jumplist';
  import KeyFooter from '../../shell/KeyFooter.svelte';
  import { elapsed } from '../../shell/labels';
  import { openRuns } from '../../shell/nav';
  import { pageKeys } from '../../shell/pageKeys';
  import { jumpOutside } from '../inbox/now';
  import { openFromNow, openReview, persistPaneContent } from '../work/nav';
  import { cardKey, columns, moveOnBoard, titleOf, workflowList } from './board';
  import RunDetail from './RunDetail.svelte';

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
  // One pair per pane (#638): two Workflows panes never pair a card with the other's.
  const { moveOut, moveIn, dispose } = movePair();
  onDestroy(dispose);

  async function load(): Promise<void> {
    const n = ++seq;
    try {
      const b = await workflowBoard({ workflow: chosen });
      if (n !== seq) return;
      board = b;
      // Keep the default core picked, so a busier run elsewhere cannot flip the board on later refreshes.
      chosen = b.workflow;
      if (landing?.workflow === b.workflow) {
        const { run } = landing;
        if (b.runs.some((x) => x.run_id === run)) {
          sel = run;
          detailOpen = true;
        }
        landing = null;
      }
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

  // The list's counts are the shared store's: it refreshes them while this or Overview shows.
  $effect(() => {
    if (visible) return workflowRuns.watch();
  });

  function pick(v: string): void {
    chosen = v;
    // The detail and the selection belong to the old workflow.
    if (detailOpen) closeDetail();
    sel = null;
    tick += 1;
    persistPaneContent(projectId, paneId, { workflow: v });
  }
  const list = $derived(
    board
      ? workflowList(
          board.workflows.map((w) => w.name),
          workflowRuns.list,
          sessions.all,
          now,
        )
      : [],
  );
  /** `[` `]` (#583): the previous or next workflow of the list. */
  function cycle(d: 1 | -1): void {
    const names = list.map((w) => w.name);
    const next = names[Math.min(names.length - 1, Math.max(0, names.indexOf(board?.workflow ?? '') + d))];
    if (next && next !== board?.workflow) pick(next);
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
  let detailOpen = $state(false);
  function closeDetail(): void {
    detailOpen = false;
    // The focused link goes away with the detail: keep the keys on the pane.
    root?.focus({ preventScroll: true });
  }
  // Overview's Enter on a run without a session (#579, `ui.select`): its workflow is picked, then the run selected with its detail open once that board arrives.
  let landing: { workflow: string; run: string } | null = null;
  $effect(() => {
    const want = ui.select;
    if (want?.view !== 'workflows' || projectId !== GLOBAL) return;
    ui.select = null;
    const workflow = untrack(() => workflowRuns.list.find((r) => r.run_id === want.key)?.workflow);
    if (!workflow) return;
    landing = { workflow, run: want.key };
    untrack(() => (workflow === chosen ? (tick += 1) : pick(workflow)));
  });
  const cols = $derived(board ? columns(board, sessions.all, now) : []);
  // Column order, so the default is the first card of the leftmost non-empty column.
  const cards = $derived(cols.flatMap((c) => c.cards));
  const cur = $derived(cards.find((p) => p.run.run_id === sel) ?? cards[0] ?? null);
  // Pin what is shown (default, stale after a workflow switch, or gone from the 24 h window): a card that moves column must not hand the selection (and the open detail) to the new first card.
  $effect(() => {
    if (cur && sel !== cur.run.run_id) sel = cur.run.run_id;
  });
  // A string: the scroll effect re-runs when the selection changes, not on every refresh that rebuilds `cur`.
  const curId = $derived(cur?.run.run_id);
  const desc = $derived(board?.description ?? '');
  const color = (r: WorkflowBoardRun) =>
    resolveProjectColor(r.project_id ? projects.byId(r.project_id)?.color : null) ?? 'var(--k-line-strong)';

  // The pane takes the keys on open, as the Queue does (InboxPane.svelte:551-553).
  $effect(() => {
    if (focused && root && !root.contains(document.activeElement)) root.focus({ preventScroll: true });
  });
  // The open run left the board: the detail unmounts, so the keys come back to the pane.
  $effect(() => {
    if (detailOpen && !cur) closeDetail();
  });
  $effect(() => {
    if (curId)
      root?.querySelector(`[data-run="${curId}"]`)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  });
  // The view header names the workflow (#577); Shell reads it while this view shows.
  $effect(() => {
    if (!visible || !name) return;
    ui.workflowHeader = { name, description: desc };
    return () => (ui.workflowHeader = null);
  });

  function move(dx: -1 | 0 | 1, dy: -1 | 0 | 1): void {
    if (!cur) return;
    const c = cols.findIndex((x) => x.cards.includes(cur));
    const to = moveOnBoard(
      cols.map((x) => x.cards.length),
      c,
      cols[c]!.cards.indexOf(cur),
      dx,
      dy,
    );
    if (to) sel = cols[to[0]]!.cards[to[1]!]!.run.run_id;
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

  /** The detail's Pull request link: Kelta's review with the tracker views on, else the host's page. */
  function openPr(r: WorkflowBoardRun): void {
    const { review, project_id: pid } = r;
    if (!review) return;
    if (settings.trackerViews && pid) void openReview(pid, { kind: 'review_detail', review });
    else
      reviewGet({ review })
        .then((d) => openExternal({ url: d.review.url }))
        .catch((err) => toasts.error(err, t('Open in browser')));
  }

  // The one key map (#661): move, open and leave; Space, h/l, [ ] and o stay the board's own below.
  $effect(() => {
    if (!visible) return;
    return pageKeys({
      'lane.next': () => move(0, 1),
      'lane.prev': () => move(0, -1),
      'lane.open': () => {
        const r = cur?.run;
        if (!r) return;
        if (canSession(r)) openSession(r);
        else detailOpen = true;
      },
      'page.leave': () => (detailOpen ? closeDetail() : navStep(-1)),
    });
  });

  function onkeydown(e: KeyboardEvent): void {
    if (e.target instanceof HTMLInputElement) return;
    // A button that is not a run card (a workflow, a detail link) keeps its own Enter and Space.
    if (
      (e.key === 'Enter' || e.key === ' ') &&
      e.target instanceof HTMLButtonElement &&
      !e.target.dataset.run
    )
      return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const r = cur?.run;
    if (e.key === ']' || e.key === '[') cycle(e.key === ']' ? 1 : -1);
    else if (!r) return;
    else if (e.key === 'l' || e.key === 'ArrowRight') move(1, 0);
    else if (e.key === 'h' || e.key === 'ArrowLeft') move(-1, 0);
    // Space shows or hides the detail (as in the Tickets list); the keyboard's way in to phases, agents, logs and the PR link.
    else if (e.key === ' ') {
      if (detailOpen) closeDetail();
      else detailOpen = true;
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
    icon="workflow"
    title={t('No workflows yet.')}
    body={t("Kelta lists the .js workflows in ~/.claude/workflows and in each project's .claude/workflows.")}
  />
{:else if board}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="wrap"
    data-page
    data-testid="workflow-board"
    bind:this={root}
    tabindex="0"
    role="group"
    aria-label={name}
    {onkeydown}
  >
    <nav class="list" aria-label={t('Workflows')}>
      {#each list as w (w.name)}
        <button
          type="button"
          tabindex="-1"
          class="wf"
          class:selected={w.name === board.workflow}
          aria-current={w.name === board.workflow ? 'true' : undefined}
          data-workflow={w.name}
          onclick={() => pick(w.name)}
        >
          <span class="wf-name"
            ><Icon name="workflow" size={14} /><span class="name" title={w.name}>{w.name}</span></span
          >
          <span class="counts"
            >{#if w.running}<span class="k-num working">{w.running}</span>
              {t('running')}{/if}{#if w.running && w.failed}<span>&#32;·&#32;</span>{/if}{#if w.failed}<span
                class="k-num failed">{w.failed}</span
              >
              {t('failed')}{/if}</span
          >
        </button>
      {/each}
    </nav>
    <div class="main">
      {#if !board.declared}
        <p class="notice" data-testid="board-notice">
          {t('{name} declares no phases in its meta. Columns come from the phases its runs report.', {
            name,
          })}
        </p>
      {/if}
      {#if stale}
        <p class="notice" data-testid="board-notice">
          {t('Could not refresh: {message}', { message: stale })}
        </p>
      {/if}
      {#if board.runs.length === 0}
        <p class="notice" data-testid="board-norun">{t('No run in the last 24 hours.')}</p>
      {/if}
      <div class="board" data-flight-bounds style:--n={cols.length}>
        {#each cols as col (col.finished ? 'finished' : 'p:' + col.title)}
          <section
            class="col"
            class:finished={col.finished}
            class:undeclared={!col.declared}
            aria-label={col.title}
            data-column={col.title}
          >
            <h3 class="head">
              <span class="rail" aria-hidden="true"><i class="station"></i></span>
              <span class="cap">
                <span
                  class="k-caption ptitle"
                  title={col.finished ? undefined : col.declared ? col.detail : t('Not in meta.phases')}
                  >{col.title}</span
                >
                <span class="k-num count">{col.cards.length}</span>
              </span>
            </h3>
            <div class="lane">
              {#each col.cards as { run: r, state } (r.run_id)}
                {@const title = titleOf(r, name)}
                {@const detail = reasonOfRun(r) ?? (col.finished ? r.result_status : r.agent)}
                <button
                  type="button"
                  tabindex="-1"
                  class="card"
                  class:selected={cur?.run === r}
                  aria-current={cur?.run === r ? 'true' : undefined}
                  data-run={r.run_id}
                  data-lane
                  data-state={state}
                  style:--project-color={color(r)}
                  animate:glide={{ duration: DURATION.move }}
                  in:moveIn={{ key: r.run_id }}
                  out:moveOut={{ key: r.run_id }}
                  onclick={() => {
                    sel = r.run_id;
                    detailOpen = true;
                    // The click focuses the card, which may leave the DOM when it changes column: keep the keys on the pane.
                    root?.focus({ preventScroll: true });
                  }}
                >
                  <StateIcon {state} label={!col.finished || state !== 'finished'} />
                  <span class="key k-mono" title={r.ticket_key ?? r.run_id}>{cardKey(r)}</span>
                  <span class="title" {title}>{title}</span>
                  {#if r.project || detail}
                    <span class="meta">
                      {#if r.project}<span class="proj"
                          ><span class="chip" aria-hidden="true"></span><span
                            class="proj-name"
                            title={r.project}>{r.project}</span
                          ></span
                        >{/if}
                      {#if detail}<span
                          class="detail"
                          class:k-mono={col.finished && r.status === 'completed'}
                          title={detail}>{detail}</span
                        >{/if}
                    </span>
                  {/if}
                  <span class="when k-num">
                    {r.status == null
                      ? elapsed(now - r.started_at_ms)
                      : relativeTime(r.ended_at_ms ?? r.last_activity_ms, now)}
                  </span>
                </button>
              {/each}
            </div>
          </section>
        {/each}
      </div>
    </div>
    {#if detailOpen && cur}
      <RunDetail
        run={cur.run}
        state={cur.state}
        title={titleOf(cur.run, name)}
        sessionId={sessionOf(cur.run)?.id}
        onsession={canSession(cur.run) ? () => openSession(cur!.run) : undefined}
        onticket={() => openTicket(cur!.run)}
        onreview={() => openPr(cur!.run)}
        onclose={closeDetail}
      />
    {/if}
    <div class="foot">
      <KeyFooter
        keys={[
          { ids: ['lane.prev', 'lane.next'], label: t('Move') },
          ...(cur ? [{ ids: ['lane.open'] }] : []),
          { ids: ['page.leave'] },
          { ids: ['page.new'] },
          { ids: ['palette.open'] },
        ]}
      />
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
    display: grid;
    grid-template-columns: 220px minmax(0, 1fr) auto;
    grid-template-rows: minmax(0, 1fr) auto;
    height: 100%;
    min-height: 0;
  }

  .foot {
    grid-column: 1 / -1;
  }

  .main {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }

  .list {
    overflow: auto;
    border-right: 1px solid var(--k-line);
    padding: var(--k-space-1) 0;
  }

  .wf {
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: var(--k-space-2) var(--k-space-3);
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .wf:hover {
    background: var(--k-bg-hover);
  }

  .wf.selected {
    background: var(--k-bg-selected-row);
  }

  .wf-name {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
    min-width: 0;
  }

  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .counts {
    padding-left: 22px;
    font-size: var(--k-font-size-xs);
    color: var(--k-fg-muted);
  }

  .counts .working {
    color: var(--k-state-working);
  }

  .counts .failed {
    color: var(--k-state-failed);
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

  .board {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: repeat(var(--n), minmax(248px, 320px));
    grid-template-rows: minmax(0, 1fr);
    justify-content: start;
    column-gap: var(--k-s2);
    padding: var(--k-s3);
    overflow-x: auto;
    overflow-y: hidden;
    background: var(--k-ground);
  }

  /* --x: the station's centre, over the cards' state icon (lane padding + card padding + half the 16px icon). */
  .col {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    --x: calc(var(--k-s2) + var(--k-s3) + 8px);
  }

  .head {
    margin: 0;
    padding-bottom: var(--k-s2);
    font: inherit;
  }

  .rail {
    position: relative;
    display: block;
    height: 12px;
  }

  .rail::before,
  .rail::after {
    content: '';
    position: absolute;
    top: 5px;
    border-top: 2px solid var(--k-line-strong);
  }

  /* The segment into this station starts in the gap, so the line runs unbroken across the headers. */
  .rail::before {
    left: calc(-1 * var(--k-s2));
    width: calc(var(--k-s2) + var(--x));
  }

  .rail::after {
    left: var(--x);
    right: 0;
  }

  .col:first-child .rail::before,
  .finished .rail::after {
    display: none;
  }

  .undeclared .rail::before {
    top: 6px;
    border-top: 1px dashed var(--k-line-strong);
  }

  .station {
    position: absolute;
    z-index: 1;
    top: 2px;
    left: calc(var(--x) - 4px);
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--k-ink-3);
  }

  .undeclared .station {
    background: var(--k-ground);
    border: 1px solid var(--k-ink-3);
  }

  .finished .station {
    top: 1px;
    left: calc(var(--x) - 5px);
    width: 10px;
    height: 10px;
    background: var(--k-ground);
    border: 2px solid var(--k-ink-3);
  }

  .cap {
    display: flex;
    align-items: baseline;
    gap: var(--k-s2);
    margin-top: var(--k-s2);
    padding: 0 var(--k-s2) 0 calc(var(--k-s2) + var(--k-s3));
    color: var(--k-ink-2);
  }

  .ptitle {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .undeclared .ptitle {
    text-decoration: underline dashed;
    text-underline-offset: 3px;
  }

  .count {
    flex: none;
    font-size: var(--k-text-meta);
    color: var(--k-ink-3);
  }

  .lane {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--k-s2);
    padding: var(--k-s2);
    overflow-y: auto;
    overscroll-behavior: contain;
    background: var(--k-sunken);
    border-radius: var(--k-r-control);
  }

  .card {
    flex: none;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: 'state key when' 'title title title' 'meta meta meta';
    align-items: center;
    column-gap: var(--k-s2);
    row-gap: var(--k-s1);
    width: 100%;
    padding: var(--k-s2) var(--k-s3);
    border: 0;
    border-radius: var(--k-r-control);
    background: var(--k-raised);
    box-shadow: inset 0 0 0 1px var(--k-line);
    color: var(--k-ink-2);
    font: inherit;
    font-size: var(--k-text-meta);
    line-height: var(--k-leading-meta);
    text-align: left;
    cursor: pointer;
  }

  .card :global(.k-state) {
    grid-area: state;
    color: var(--k-ink);
  }

  .card[data-state='needs'] {
    background: var(--k-state-needs-tint);
  }

  .card[data-state='failed'] {
    background: var(--k-state-failed-tint);
  }

  /* The flying copy (#638) crosses other columns: opaque (the dark tints are translucent) and lifted. */
  .card:global([data-travel]) {
    background-color: var(--k-raised);
    box-shadow: var(--k-shadow);
  }

  .card:global([data-travel])[data-state='needs'] {
    background-image: linear-gradient(var(--k-state-needs-tint), var(--k-state-needs-tint));
  }

  .card:global([data-travel])[data-state='failed'] {
    background-image: linear-gradient(var(--k-state-failed-tint), var(--k-state-failed-tint));
  }

  @media (hover: hover) and (pointer: fine) {
    .card:not(.selected):hover {
      box-shadow: inset 0 0 0 1px var(--k-line-strong);
    }
  }

  .card:active {
    background: var(--k-select);
  }

  .card.selected {
    box-shadow: inset 0 0 0 2px var(--k-ink-3);
  }

  .wrap:focus-within .card.selected {
    box-shadow: inset 0 0 0 2px var(--k-focus);
  }

  /* A long key (PLATFORM-12345) ellipsizes in its track, full key in its title (#627 spec). */
  .key {
    grid-area: key;
    justify-self: start;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .when {
    grid-area: when;
    white-space: nowrap;
  }

  .title {
    grid-area: title;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: var(--k-text-body);
    line-height: var(--k-leading-body);
    font-weight: 500;
    color: var(--k-ink);
  }

  .card[data-state='finished'] .title {
    color: var(--k-ink-2);
  }

  .meta {
    grid-area: meta;
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    min-width: 0;
  }

  .proj {
    flex: 0 1 auto;
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    min-width: 0;
    max-width: 50%;
  }

  /* The project line chip, as Overview's (OverviewPane.svelte). */
  .chip {
    flex: none;
    width: 4px;
    height: 12px;
    border-radius: 1px;
    background: var(--project-color);
  }

  .proj-name,
  .detail {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .detail {
    flex: 1 1 auto;
  }
</style>
