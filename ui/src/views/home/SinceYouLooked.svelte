<script lang="ts">
  import { tick } from 'svelte';

  import type { WorkEvent } from '$lib/gen';
  import { formatDate, t, tn } from '$lib/i18n/index.svelte';
  import { openExternal, workSince, workSinceMark } from '$lib/ipc/commands';
  import { layout, projects, toasts, ui, work } from '$lib/stores';
  import { Icon } from '$lib/ui';

  import { goToWork } from '../work/nav';
  import { homeRows } from './rows';
  import { ciFailing, onePerItem, resumable, rowOf, summaryOf, wordOf } from './since';

  let { shown }: { shown: boolean } = $props();

  const KEY = 'kelta.since.v1';
  const MAX = 8;
  const DWELL_MS = 3000;

  let events = $state<WorkEvent[]>([]);
  let lookedAt = $state<number | null>(null);
  let open = $state(false);
  let more = $state(false);
  let columnWidth = $state(0);
  let dwelled = $state(false);
  let toggle = $state<HTMLButtonElement>();
  let line = $state<HTMLElement>();

  export function fold(): boolean {
    if (!open || columnWidth) return false;
    open = false;
    if (line?.contains(document.activeElement)) toggle?.focus({ preventScroll: true });
    return true;
  }

  const onScreen = $derived(events.length > 0 && (columnWidth > 0 || open));

  $effect(() => {
    if (!shown || !onScreen || dwelled) return;
    const timer = setTimeout(() => (dwelled = true), DWELL_MS);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    if (!shown) return;
    let live = true;
    let seen = 0;
    let empty = false;
    lookedAt = Number(localStorage.getItem(KEY)) || null;
    workSince()
      .then((d) => {
        if (!live) return;
        events = onePerItem([...d.events].reverse());
        seen = d.events.at(-1)?.seq ?? 0;
        empty = d.events.length === 0;
      })
      .catch((err: unknown) => console.warn('[kelta] work_since failed', err));
    return () => {
      live = false;
      if (dwelled || empty) localStorage.setItem(KEY, String(Date.now()));
      if (dwelled && seen)
        workSinceMark({ seq: seen }).catch((err: unknown) =>
          console.warn('[kelta] work_since_mark failed', err),
        );
      dwelled = false;
      events = [];
      open = false;
      more = false;
    };
  });

  const hhmm = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const since = $derived(events.length ? hhmm(lookedAt ?? Date.parse(events.at(-1)!.at)) : '');
  const heading = $derived(t('Since you looked at {time}', { time: since }));
  const listed = $derived(more ? events : events.slice(0, MAX));
  const summary = $derived(summaryOf(events));

  async function openEvent(e: WorkEvent, el: HTMLElement): Promise<void> {
    const item = work.get(e.work_item_id);
    const row = rowOf(homeRows(), e.work_item_id, item);
    if (row) {
      ui.select = { view: 'overview', key: row.id };
      await tick();
      const page = el.closest<HTMLElement>('[data-page]');
      page
        ?.querySelector(`[data-lane][data-id="${CSS.escape(row.id)}"]`)
        ?.scrollIntoView({ block: 'nearest' });
      page?.focus({ preventScroll: true });
      return;
    }
    if (!item) {
      toasts.info(t('This work item is gone.'));
      return;
    }
    await layout.ensure(item.project_id).catch(() => undefined);
    const hasTab = layout.get(item.project_id)?.tabs.some((tab) => tab.work_item_id === item.id);
    if (hasTab || resumable(item)) await goToWork(item);
    else if (item.pr_url)
      openExternal({ url: item.pr_url }).catch((err: unknown) => toasts.error(err, t('Open in browser')));
    else toasts.info(t('This work is closed and has no pull request.'));
  }

  async function showMore(ev: MouseEvent & { currentTarget: HTMLElement }): Promise<void> {
    const rows = ev.currentTarget.parentElement;
    more = true;
    await tick();
    rows?.querySelectorAll<HTMLElement>('.row')[MAX]?.focus();
  }
</script>

{#if events.length}
  <aside class="column" data-testid="home-since" aria-label={heading} bind:clientWidth={columnWidth}>
    <h2>{heading}</h2>
    {@render list()}
  </aside>
  <div class="line" data-testid="home-since-compact" bind:this={line}>
    <button
      type="button"
      class="toggle"
      bind:this={toggle}
      data-testid="home-since-line"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      <span class="k-num"
        >{t('Since {time}:', { time: since })}
        {#each summary as part, i (part.text)}{i ? ', ' : ''}<span class:fail={part.fail}>{part.text}</span
          >{/each}</span
      >
      <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} />
    </button>
    {#if open}{@render list()}{/if}
  </div>
{/if}

{#snippet list()}
  <div class="rows">
    {#each listed as e (e.seq)}
      <button
        type="button"
        class="row"
        data-testid="home-since-row"
        data-work={e.work_item_id}
        onclick={(ev) => void openEvent(e, ev.currentTarget)}
      >
        <span class="time k-num">{hhmm(Date.parse(e.at))}</span>
        <span class="word" class:fail={e.status.kind === 'failed' || ciFailing(e.status)}>{wordOf(e)}</span>
        <span class="title">{e.title ?? ''}</span>
        <span class="project">{projects.byId(e.project_id)?.name ?? ''}</span>
      </button>
    {/each}
    {#if events.length > listed.length}
      <button type="button" class="more" data-testid="home-since-more" onclick={(ev) => void showMore(ev)}
        >{tn('and {n} more', 'and {n} more', events.length - listed.length)}</button
      >
    {/if}
  </div>
{/snippet}

<style>
  .column {
    display: none;
    grid-column: 2;
    grid-row: 1 / 4;
    flex-direction: column;
    width: 332px;
    min-height: 0;
    overflow-y: auto;
    padding: var(--k-s3) var(--k-s4) var(--k-s3) 0;
  }
  h2 {
    display: flex;
    align-items: center;
    height: 28px;
    margin: 0;
    font: var(--type-lane);
    font-weight: 700;
    color: var(--ink-1);
  }
  .line {
    grid-row: 2;
    grid-column: 1;
    margin: 0 var(--k-s4) var(--k-s2);
  }
  .line .rows {
    max-height: calc(9 * 28px);
    overflow-y: auto;
  }
  .toggle,
  .more {
    display: inline-flex;
    align-items: center;
    gap: var(--k-s1);
    height: 28px;
    padding: 0 var(--k-s1);
    border: 0;
    background: transparent;
    color: var(--ink-2);
    font: var(--type-meta);
    cursor: pointer;
  }
  .toggle {
    padding: 0;
  }
  .rows {
    display: grid;
    grid-template-columns: 40px minmax(96px, max-content) minmax(0, 1fr) auto;
  }
  .column .rows {
    grid-template-columns: 40px minmax(96px, 128px) minmax(0, 1fr) auto;
  }
  .more {
    grid-column: 1 / -1;
    justify-self: start;
  }
  .row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
    align-items: center;
    gap: var(--k-s2);
    width: 100%;
    height: 28px;
    padding: 0 var(--k-s1);
    border: 0;
    border-bottom: 1px solid var(--rule-1);
    background: transparent;
    color: var(--ink-2);
    font: var(--type-meta);
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .row:hover,
  .more:hover {
    background: var(--k-bg-hover);
  }
  .row:focus-visible,
  .toggle:focus-visible,
  .more:focus-visible {
    outline-offset: -2px;
  }
  .time {
    color: var(--ink-3);
  }
  .word {
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
    color: var(--ink-1);
  }
  .fail {
    color: var(--fail);
  }
  .title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .project {
    max-width: 80px;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--ink-3);
  }
  @container (min-width: 1280px) {
    .column {
      display: flex;
    }
    .line {
      display: none;
    }
  }
  @media (max-height: 699px), (max-width: 1099px) {
    .column {
      display: none;
    }
    .line {
      display: block;
    }
  }
</style>
