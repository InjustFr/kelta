<script lang="ts">
  // Home (#658): every work item, grouped by project, each on its own line track.
  import type { PaneProps } from '$app/registry';
  import { SvelteSet } from 'svelte/reactivity';
  import { untrack } from 'svelte';

  import { dispatch, type ActionHandler } from '$lib/actions';
  import type { ProjectId } from '$lib/gen';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { isDecision } from '$lib/state';
  import { GLOBAL, projects, toasts, ui, workflowRuns } from '$lib/stores';
  import { Button, currentPlatform, EmptyState, formatChord, Icon, ICON_FOR, LineTrunk } from '$lib/ui';
  import { confirmSentence } from '$lib/ui/InlineConfirm.svelte';
  import { LINE_STAGES } from '$lib/ui/lineStage';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { inlineConfirm } from '../../shell/confirm.svelte';
  import { navStep } from '../../shell/jumplist';
  import KeyFooter, { type FooterKey } from '../../shell/KeyFooter.svelte';
  import { chordFor } from '../../shell/labels';
  import { railProjects } from '../../shell/nav';
  import { pageKeys } from '../../shell/pageKeys';
  import { anchorOf, recentStop, stopRow } from '../../shell/stop.svelte';
  import { lane as newWork } from '../capture/lane.svelte';
  import { openPage } from '../session/page';
  import { blockedReason } from '../work/actions';
  import { onStop } from '../work/ui.svelte';
  import DecisionPanel from './DecisionPanel.svelte';
  import LaneRow from './LaneRow.svelte';
  import { bucketOf, counts, lanes, phrases, STATION_WORD, stateTime, type Bucket, type Lane } from './lanes';
  import { canDrop, dropQuestion, dropRow, homeRows, kindOf, openRow, type HomeRow } from './rows';
  import SinceYouLooked from './SinceYouLooked.svelte';

  let { tabId, focused, visible: shown }: PaneProps<'overview'> = $props();

  const open = (r: HomeRow) => (tabId === GLOBAL ? openPage(r) : void openRow(r));

  // The rows without their state clock: `since` (the core's time in state) is what this window falls back on.
  // The clock follows these rows and they read its `now` (Stalled, the 24 h cut); the closure defers the read until it exists.
  const now = () => clock.now;
  const base = $derived(homeRows(now()));
  const clock = stateClock(() => base.map((r) => [r.id, r.state, r.since] as const), undefined, 60_000);
  const rows = $derived(base.map((r): HomeRow => ({ ...r, at: clock.since.get(r.id)?.at ?? r.since })));

  // The runs (#579): the store refreshes them while Home shows.
  $effect(() => {
    if (shown) return workflowRuns.watch();
  });

  const rail = $derived(railProjects());
  const live = $derived(lanes(rows, rail, clock.now));
  const openIds = (ls: Lane[]) => ls.flatMap((l) => l.open.map((r) => r.id));
  // Rows never reorder while the list has focus: a change applies on blur or after 2 s without a key or click.
  let held = $state<string[] | null>(null);
  let poked = $state(0);
  const wanted = $derived(openIds(live).join(','));
  const settled = $derived(held ? lanes(rows, rail, clock.now, held) : live);
  // A re-armed one-shot, no interval (ARCHITECTURE §13); `wanted` only changes when the order does.
  $effect(() => {
    void poked;
    if (!held || wanted === held.join(',')) return;
    const timer = setTimeout(() => (held = wanted ? wanted.split(',') : []), 2000);
    return () => clearTimeout(timer);
  });

  let filter = $state<Bucket | null>(null);
  let since = $state<SinceYouLooked>();
  let panelId = $state<string | null>(null);
  const expanded = new SvelteSet<string>();
  const foldLabel = (l: Lane) => tn('{n} done today', '{n} done today', l.done.length);
  const doneShown = (l: Lane) => filter === 'done' || expanded.has(l.key);
  const all = $derived(settled.flatMap((l) => [...l.open, ...l.done]));
  const headline = $derived(phrases(counts(all)));
  const view = $derived(
    settled
      .map((l) => ({
        ...l,
        words: phrases(counts([...l.open, ...l.done]))
          .map((p) => p.text)
          .join(', '),
        open: (filter ? l.open.filter((r) => bucketOf(r) === filter) : l.open).filter(
          (r) => r.id !== panelId,
        ),
        done: !filter || filter === 'done' ? l.done : [],
      }))
      .filter((l) => !filter || l.open.length || l.done.length),
  );
  const visible = $derived(view.flatMap((l) => [...l.open, ...(doneShown(l) ? l.done : [])]));
  // A filter whose phrase is gone (the last waiting session answered, midnight) clears itself instead of leaving a blank list.
  $effect(() => {
    if (filter && !headline.some((p) => p.bucket === filter)) filter = null;
  });

  // First run (DIRECTION §11): no project of Kelta's own yet, Home only.
  const firstRun = $derived(projects.loaded && projects.list.every((p) => p.builtin));
  // Nothing listed: the open projects as rows, Enter opens capture on one.
  const emptyProjects = $derived(
    all.length === 0 && !firstRun ? view.flatMap((l) => (l.project ? [l.project] : [])) : [],
  );
  let projAt = $state(0);
  const projCur = $derived(emptyProjects[Math.min(projAt, emptyProjects.length - 1)] ?? null);
  const captureChord = $derived(chordFor('capture.open'));
  const startIn = (id: ProjectId): void => void dispatch('capture.open', { project: id });

  let selId = $state<string | null>(null);
  // A selected row that leaves the list hands the selection to the row now at its index.
  let lastIdx = 0;
  const cur = $derived(
    visible.find((r) => r.id === selId) ?? visible[Math.min(lastIdx, visible.length - 1)] ?? null,
  );
  $effect(() => {
    const i = visible.findIndex((r) => r.id === selId);
    if (i >= 0) lastIdx = i;
  });
  // New work opens on the selected lane's project (#659).
  $effect(() => {
    if (!shown || !focused) return; // a terminal focused beside this pane has no focused lane
    newWork.project = cur?.project?.id ?? projCur?.id ?? null;
    return () => (newWork.project = null);
  });

  // A notification's run, or a palette pick: land on its row, unfolding the done fold that holds it.
  $effect(() => {
    const want = ui.select;
    if (want?.view !== 'overview') return;
    selId = want.key;
    if (untrack(() => filter && !visible.some((r) => r.id === want.key))) filter = null;
    const l = untrack(() => settled.find((x) => x.done.some((r) => r.id === want.key)));
    if (l) expanded.add(l.key);
    ui.select = null;
  });

  let root = $state<HTMLElement>();
  let listbox = $state<HTMLElement>();

  $effect(() => {
    if (focused && root && !root.contains(document.activeElement)) listbox?.focus({ preventScroll: true });
  });

  function step(delta: number): void {
    if (visible.length === 0) {
      if (emptyProjects.length)
        projAt = Math.min(
          emptyProjects.length - 1,
          Math.max(0, (projCur ? emptyProjects.indexOf(projCur) : 0) + delta),
        );
      return;
    }
    const at = cur ? visible.indexOf(cur) : -1;
    const next = visible[Math.min(visible.length - 1, Math.max(0, at + delta))];
    if (next) select(next);
  }

  function select(next: HomeRow): void {
    inlineConfirm.cancel();
    selId = next.id;
    root?.querySelector(`[data-id="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  const curItem = $derived(cur?.item ?? null);
  const panelDrop = $derived.by(() => {
    const r = rows.find((x) => x.id === panelId);
    return r && kindOf(r) === 'failed' && canDrop(r) ? r : null;
  });
  const picked = $derived(visible.some((r) => r.id === selId));
  const dropTarget = $derived(!picked && panelDrop ? panelDrop : cur);

  /** `⌘.` (#654): stops the row the user selected; a default or handed-over row only answers when no stop just happened, else stopAction's `last` takes it. */
  const stopSelected = (): boolean =>
    !!cur &&
    (cur.attempts ?? 1) <= 1 &&
    (cur.id === selId || !recentStop()) &&
    stopRow(cur, anchorOf(root?.querySelector(`[data-id="${CSS.escape(cur.id)}"]`)));

  // The one key map (#661): Home's handlers while it shows.
  $effect(() => {
    if (!shown) return;
    const keys: Record<string, ActionHandler> = {
      'lane.next': () => step(1),
      'lane.prev': () => step(-1),
      'lane.open': () => {
        if (cur) open(cur);
        else if (projCur) startIn(projCur.id);
      },
      'lane.diff': () => {
        if (curItem) void dispatch('work.review_diff', { id: curItem.id });
      },
      'lane.approve': () => {
        if (curItem) void dispatch('work.merge', { id: curItem.id });
      },
      'lane.drop': () => {
        if (dropTarget && canDrop(dropTarget) && inlineConfirm.press(dropTarget.id)) dropRow(dropTarget);
      },
      'page.leave': () => {
        if (inlineConfirm.pending) inlineConfirm.cancel();
        else if (filter) filter = null;
        else if (!since?.fold()) navStep(-1);
      },
    };
    // A key of the map is activity too: it re-arms the 2 s hold (these keys never reach the section's onkeydown).
    const off = pageKeys(
      Object.fromEntries(Object.entries(keys).map(([id, fn]) => [id, (a) => (poked++, fn(a))])),
    );
    return () => {
      off();
      inlineConfirm.cancel(); // a half-asked drop does not wait for the next visit
    };
  });

  const dropChord = $derived(chordFor('lane.drop') ?? 'mod+backspace');
  // The row's own question is inside a button, so a screen reader hears this region instead.
  const announce = $derived.by(() => {
    const r = [...visible, ...(panelDrop ? [panelDrop] : [])].find((v) => v.id === inlineConfirm.pending);
    return r ? confirmSentence(dropQuestion(r), dropChord) : '';
  });

  const footer = $derived<FooterKey[]>([
    { ids: ['lane.prev', 'lane.next'], label: t('Move') },
    ...(cur || projCur ? [{ ids: ['lane.open'] }] : []),
    ...(visible.some((r) => isDecision(r.state)) ? [{ ids: ['decision.next'] }] : []),
    ...(curItem && !blockedReason('review_diff', curItem) ? [{ ids: ['lane.diff'] }] : []),
    ...(curItem && !blockedReason('merge', curItem) ? [{ ids: ['lane.approve'] }] : []),
    ...(dropTarget && canDrop(dropTarget) ? [{ ids: ['lane.drop'] }] : []),
    ...(toasts.undoId !== null ? [{ ids: ['page.undo'] }] : []),
    { ids: ['page.new'] },
    { ids: ['palette.open'] },
  ]);

  function onkeydown(e: KeyboardEvent): void {
    poked++;
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if (e.key !== 'ArrowRight' || !cur) return;
    const l = view.find((x) => x.open.includes(cur) || x.done.includes(cur));
    if (l?.done.length) expanded.add(l.key);
    e.preventDefault();
  }

  const branchOf = (l: Lane) => (l.project?.repos.find((r) => r.primary) ?? l.project?.repos[0])?.base;
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="k-listpane home"
  data-page
  data-testid="home-pane"
  bind:this={root}
  use:onStop={stopSelected}
  tabindex="-1"
  onfocus={() => listbox?.focus({ preventScroll: true })}
  {onkeydown}
  onfocusin={() => (held ??= openIds(live))}
  onfocusout={(e) => {
    if (!root?.contains(e.relatedTarget as Node | null)) held = null;
  }}
  onpointerdown={() => poked++}
>
  <p class="k-visually-hidden" aria-live="polite">{announce}</p>
  {#if all.length}
    <p class="headline" data-testid="home-headline">
      {#if !panelId}{t('Nothing needs you.') + ' '}{/if}
      {#each headline as p, i (p.bucket)}
        <button
          type="button"
          data-bucket={p.bucket}
          aria-pressed={filter === p.bucket}
          onclick={() => (filter = filter === p.bucket ? null : p.bucket)}
          >{p.text}{i === headline.length - 1 ? '.' : ','}</button
        >
      {/each}
    </p>
  {/if}
  <SinceYouLooked bind:this={since} {shown} />
  <div class="list" data-testid="home-list">
    <DecisionPanel
      {rows}
      now={clock.now}
      {shown}
      onleave={() => {
        selId = null;
        listbox?.focus({ preventScroll: true });
      }}
      oncurrent={(id) => (panelId = id)}
    />
    {#if firstRun}
      <EmptyState
        icon={ICON_FOR.project}
        title={t('Add a project to start.')}
        body={t('Pick a folder with a git repository. Kelta finds its repos and remotes.')}
      >
        {#snippet actions()}
          <Button variant="primary" onclick={() => ui.openSheet('project_new')}>{t('Add project...')}</Button>
          <button type="button" class="k-link" onclick={() => void dispatch('claude.setup')}
            >{t('Set up with Claude')}</button
          >
        {/snippet}
      </EmptyState>
    {:else if all.length === 0}
      <EmptyState
        icon={ICON_FOR.overview}
        title={t('Nothing running.')}
        body={captureChord
          ? t('Press {chord} to start Claude in a project.', {
              chord: formatChord(captureChord).join(currentPlatform() === 'macos' ? '' : '+'),
            })
          : undefined}
      />
    {:else}
      <div class="stations" aria-hidden="true" data-testid="home-stations">
        <span></span><span></span>
        <span class="names"
          >{#each LINE_STAGES as s (s)}<span>{t(STATION_WORD[s])}</span>{/each}</span
        >
      </div>
    {/if}
    <div
      class="lanes"
      role="listbox"
      tabindex="0"
      data-page
      data-testid="home-listbox"
      bind:this={listbox}
      aria-label={t('Home')}
      aria-activedescendant={cur ? `home-row-${cur.id}` : undefined}
    >
      {#each view as lane (lane.key)}
        <section
          class="lane"
          role="group"
          data-testid="home-lane"
          data-project={lane.key}
          aria-label={lane.project?.name ?? t('No project')}
        >
          <div
            class="head"
            data-testid="home-lane-head"
            data-project={lane.key}
            aria-current={all.length === 0 && lane.project && lane.project.id === projCur?.id
              ? 'true'
              : undefined}
          >
            <LineTrunk color={lane.project?.color} head end={!lane.open.length && !lane.done.length} />
            <span class="name">{lane.project?.name ?? t('No project')}</span>
            {#if branchOf(lane)}<span class="branch">{branchOf(lane)}</span>{/if}
            <span class="words">{lane.words}</span>
          </div>
          {#each lane.open as row (row.id)}
            {@render laneRow(row)}
          {/each}
          {#if lane.done.length}
            <button
              type="button"
              role="option"
              tabindex="-1"
              class="fold"
              data-testid="home-fold"
              aria-selected="false"
              aria-label={doneShown(lane)
                ? t('{label}, shown', { label: foldLabel(lane) })
                : t('{label}, hidden', { label: foldLabel(lane) })}
              onclick={() => {
                if (filter === 'done') return; // already shown
                if (!expanded.delete(lane.key)) expanded.add(lane.key);
              }}
            >
              <LineTrunk color={lane.project?.color} />
              {foldLabel(lane)}
              <Icon name={doneShown(lane) ? 'chevron-down' : 'chevron-right'} size={14} />
            </button>
            {#if doneShown(lane)}
              {#each lane.done as row (row.id)}
                {@render laneRow(row)}
              {/each}
            {/if}
          {/if}
        </section>
      {/each}
    </div>
  </div>
  <div class="foot"><KeyFooter keys={footer} /></div>
</div>

{#snippet laneRow(row: HomeRow)}
  <LaneRow
    {row}
    selected={cur?.id === row.id}
    time={stateTime(clock.now - row.at)}
    confirm={inlineConfirm.pending === row.id ? dropQuestion(row) : null}
    onselect={() => {
      inlineConfirm.cancel();
      selId = row.id;
      listbox?.focus({ preventScroll: true });
    }}
    onopen={() => open(row)}
  />
{/snippet}

<style>
  .home {
    --home-cols: 24px minmax(0, 300px) 280px minmax(0, 1fr) 88px;
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto auto minmax(0, 1fr) auto;
  }
  .headline {
    grid-row: 1;
    font: var(--type-status);
    margin: var(--k-s3) var(--k-s4);
  }
  .headline button {
    border: 0;
    padding: 0;
    margin-right: 0.3em;
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: pointer;
  }
  .headline button:hover {
    color: var(--ink-1);
  }
  .headline button:focus-visible,
  .fold:focus-visible {
    outline-offset: -2px;
  }
  .headline :is([data-bucket='needs'], [data-bucket='turn']) {
    color: var(--signal-text);
  }
  .headline [data-bucket='failed'] {
    color: var(--fail);
  }
  .headline:has([aria-pressed='true']) button:not([aria-pressed='true']) {
    color: var(--ink-3);
  }
  .lanes {
    outline: none;
  }
  .home:has(.lanes:focus-visible) {
    box-shadow: inset 0 0 0 2px var(--k-focus);
  }
  .list {
    grid-row: 3;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    scrollbar-gutter: stable; /* no width shift when 200 rows overflow */
    padding: 0 var(--k-s3);
  }
  .stations {
    display: grid;
    grid-template-columns: var(--home-cols);
    font: var(--type-station);
    color: var(--ink-3);
  }
  .names {
    display: flex;
    justify-content: space-between;
  }
  .lane {
    margin-bottom: 12px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    height: 28px;
    border-bottom: 1px solid var(--rule-1);
    white-space: nowrap;
  }
  .head[aria-current='true'] {
    background: var(--surface-1);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font: var(--type-lane);
    font-weight: 700;
  }
  .branch {
    flex: none;
    font: var(--type-code);
    color: var(--ink-3);
  }
  .words {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    padding-right: var(--k-s2);
    font: var(--type-meta);
    color: var(--ink-3);
  }
  .fold {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    width: 100%;
    height: 28px;
    padding: 0;
    border: 0;
    border-bottom: 1px solid var(--rule-1);
    background: transparent;
    color: var(--ink-2);
    font: var(--type-meta);
  }
  .fold:hover {
    background: var(--k-bg-hover);
  }
  /* A narrow pane keeps the status word: the track shrinks, the stations header goes. */
  @container (max-width: 700px) {
    .list {
      --home-cols: 24px minmax(0, 1.5fr) 100px minmax(96px, 1fr) 64px;
    }
    .stations {
      display: none;
    }
  }
  .foot {
    grid-row: 4;
    grid-column: 1 / -1;
  }
</style>
