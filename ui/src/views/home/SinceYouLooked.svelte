<script lang="ts">
  import { tick } from 'svelte';

  import type { WorkEvent, WorkStatus } from '$lib/gen';
  import { formatDate, t, tn } from '$lib/i18n/index.svelte';
  import { workSince, workSinceMark } from '$lib/ipc/commands';
  import { projects, toasts, ui, work } from '$lib/stores';
  import { Icon } from '$lib/ui';

  import { goToWork } from '../work/nav';
  import { homeRows } from './rows';

  let { shown }: { shown: boolean } = $props();

  const KEY = 'kelta.since.v1';
  const MAX = 8;

  let events = $state<WorkEvent[]>([]);
  let lookedAt = $state<number | null>(null);
  let open = $state(false);
  let more = $state(false);

  $effect(() => {
    if (!shown) return;
    let live = true;
    let seen = 0;
    lookedAt = Number(localStorage.getItem(KEY)) || null;
    workSince()
      .then((d) => {
        if (!live) return;
        events = [...d.events].reverse();
        seen = d.events.at(-1)?.seq ?? 0;
      })
      .catch((err: unknown) => console.warn('[kelta] work_since failed', err));
    return () => {
      live = false;
      localStorage.setItem(KEY, String(Date.now()));
      if (seen)
        workSinceMark({ seq: seen }).catch((err: unknown) =>
          console.warn('[kelta] work_since_mark failed', err),
        );
      events = [];
      open = false;
      more = false;
    };
  });

  const hhmm = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' });
  const since = $derived(events.length ? hhmm(lookedAt ?? Date.parse(events.at(-1)!.at)) : '');
  const heading = $derived(t('Since you looked at {time}', { time: since }));
  const listed = $derived(more ? events : events.slice(0, MAX));
  const summary = $derived.by(() => {
    const n = (k: WorkStatus['kind']) => events.filter((e) => e.status.kind === k).length;
    const [r, m, f] = [n('released'), n('merged'), n('failed')];
    const parts = [
      ...(r ? [tn('{n} released', '{n} released', r)] : []),
      ...(m ? [tn('{n} merged', '{n} merged', m)] : []),
      ...(f ? [tn('{n} failed', '{n} failed', f)] : []),
    ];
    return parts.length ? parts.join(', ') : tn('{n} event', '{n} events', events.length);
  });

  const ciFailing = (s: WorkStatus) => s.kind === 'review_ready' && (s.ci === 'failure' || s.ci === 'error');

  function wordOf(e: WorkEvent): string {
    const s = e.status;
    switch (s.kind) {
      case 'released':
        return t('Released');
      case 'merged':
        return t('Merged');
      case 'review_ready':
        return ciFailing(s) ? t('CI failing') : s.ci === 'success' ? t('CI passing') : t('PR opened');
      case 'finished_no_changes':
        return t('Finished');
      case 'stopped':
        return t('Stopped');
      case 'failed':
        return s.phase ? t('Failed at {phase}', { phase: s.phase }) : t('Failed');
      default:
        return e.words;
    }
  }

  async function openEvent(e: WorkEvent, el: HTMLElement): Promise<void> {
    const row = homeRows().find((r) => r.session?.work_item_id === e.work_item_id);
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
    const item = work.get(e.work_item_id);
    if (item) await goToWork(item);
    else toasts.info(t('This work item is gone.'));
  }
</script>

{#if events.length}
  <aside class="column" data-testid="home-since" aria-label={heading}>
    <h2>{heading}</h2>
    {@render list()}
  </aside>
  <div class="line" data-testid="home-since-compact">
    <button
      type="button"
      class="toggle"
      data-testid="home-since-line"
      aria-expanded={open}
      onclick={() => (open = !open)}
    >
      <span class="k-num">{t('Since {time}: {what}', { time: since, what: summary })}</span>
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
      <button type="button" class="more" data-testid="home-since-more" onclick={() => (more = true)}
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
  .row {
    display: flex;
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
    flex: none;
    width: 40px;
    color: var(--ink-3);
  }
  .word {
    flex: none;
    width: 104px;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 600;
    color: var(--ink-1);
  }
  .word.fail {
    color: var(--fail);
  }
  .title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .project {
    flex: none;
    max-width: 96px;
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
</style>
