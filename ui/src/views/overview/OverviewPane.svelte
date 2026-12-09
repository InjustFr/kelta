<script lang="ts">
  // The Overview (DIRECTION #570 §5.1): every Claude session and workflow run across open projects, by state.
  import type { PaneProps } from '$app/registry';
  import { SvelteSet } from 'svelte/reactivity';

  import { dispatch } from '$lib/actions';
  import { t, tn } from '$lib/i18n/index.svelte';
  import { sessionTextTail, sessionWrite } from '$lib/ipc/commands';
  import type { ProjectId } from '$lib/gen';
  import { isDecision, STATE_WORD, type RunState } from '$lib/state';
  import { projects, toasts, ui, workflowRuns } from '$lib/stores';
  import { inflight } from '$lib/stores/inflight.svelte';
  import { resolveProjectColor } from '$lib/theme';
  import {
    Button,
    currentPlatform,
    EmptyState,
    formatChord,
    Icon,
    ICON_FOR,
    Menu,
    type MenuItem,
  } from '$lib/ui';
  import { DURATION, glide } from '$lib/ui/motion';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { chordFor, elapsed } from '../../shell/labels';
  import { railProjects } from '../../shell/nav';
  import {
    anchorOf,
    recentStop,
    runStopItem,
    runStopItems,
    stopItems,
    stopRow,
  } from '../../shell/stop.svelte';
  import { answer, detectMenu } from '$lib/claudeAnswer';
  import { questionOf } from '../work/phase';
  import { onStop } from '../work/ui.svelte';
  import { clearOverviewFilter, overviewFilter } from './filter.svelte';
  import { filterRows, groupRows, type OverviewRow as Row } from './overview';
  import OverviewDetail from './OverviewDetail.svelte';
  import OverviewRow from './OverviewRow.svelte';
  import { openRow, overviewRows } from './rows';

  let { focused, visible: shown }: PaneProps<'overview'> = $props();

  // The rows without their state clock: `first` is the fallback when this window never saw another state.
  // The clock follows these rows and they read its `now` (Stalled, the 24 h cut); the closure defers the read until it exists.
  const now = () => clock.now;
  const base = $derived(overviewRows(now()));

  // Rows that just entered Needs you: the tint plays once.
  const fresh = new SvelteSet<string>();
  const clock = stateClock(
    () => base.map((r) => [r.id, r.state, r.first] as const),
    (id, state) => state !== null && isDecision(state) && fresh.add(id),
    60_000,
  );
  const rows = $derived(base.map((r) => ({ ...r, at: clock.since.get(r.id)?.at ?? r.first })));

  // The runs (#579): the store refreshes them while Overview or Workflows shows.
  $effect(() => {
    if (shown) return workflowRuns.watch();
  });

  const groups = $derived(groupRows(filterRows(rows, overviewFilter.text, overviewFilter.project)));
  let idleOpen = $state(false);
  // Only Finished rows left: the group unfolds by itself.
  const idleShown = $derived(idleOpen || groups.every((g) => g.state === 'finished'));

  type Line = { key: string } & (
    | { type: 'caption'; state: RunState; count: number }
    | { type: 'fold'; count: number }
    | { type: 'row'; row: Row }
  );
  const lines = $derived<Line[]>(
    groups.flatMap((g): Line[] => {
      const rs = g.rows.map((row): Line => ({ key: `r:${row.id}`, type: 'row', row }));
      return g.state === 'finished'
        ? [{ key: 'fold', type: 'fold', count: g.rows.length }, ...(idleShown ? rs : [])]
        : [{ key: `c:${g.state}`, type: 'caption', state: g.state, count: g.rows.length }, ...rs];
    }),
  );
  const visible = $derived(lines.flatMap((l) => (l.type === 'row' ? [l.row] : [])));

  const filtered = $derived(!!overviewFilter.text || !!overviewFilter.project);
  // First run (DIRECTION §11): no project of Kelta's own yet, Home only.
  const firstRun = $derived(projects.loaded && projects.list.every((p) => p.builtin));
  // Nothing listed and no filter: the open projects as rows, Enter opens capture on one.
  const emptyProjects = $derived(lines.length === 0 && !filtered && !firstRun ? railProjects() : []);
  let projAt = $state(0);
  const projCur = $derived(emptyProjects[Math.min(projAt, emptyProjects.length - 1)] ?? null);
  const query = $derived(
    overviewFilter.text.trim() ||
      (overviewFilter.project && projects.byId(overviewFilter.project)?.name) ||
      '',
  );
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

  let root = $state<HTMLElement>();
  let filtering = $state(false);
  let filterEl = $state<HTMLInputElement>();
  let menu = $state<{ x: number; y: number } | null>(null);
  let rowMenu = $state<{ row: Row; x: number; y: number } | null>(null);

  const rowEl = (r: Row): Element | null | undefined =>
    root?.querySelector(`[data-id="${CSS.escape(r.id)}"]`);
  /** `⌘.` (#654): stops the row the user selected; a default or handed-over row only answers when no stop just happened; else it falls through to stopAction's `last`. */
  const stopSelected = (): boolean =>
    !!cur && (cur.id === selId || !recentStop()) && stopRow(cur, anchorOf(rowEl(cur)));
  const rowItems = (r: Row): MenuItem[] => (r.run ? runStopItems(r.run) : stopItems(r.session));

  $effect(() => {
    if (focused && !filtering && !menu && !rowMenu && root && !root.contains(document.activeElement))
      root.focus({ preventScroll: true });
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
    if (!next) return;
    selId = next.id;
    root?.querySelector(`[data-id="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  function filterKeys(e: KeyboardEvent): void {
    if (e.key === 'Escape') overviewFilter.text = '';
    else if (e.key !== 'Enter' && e.key !== 'ArrowDown') return;
    filtering = false;
    root?.focus();
    e.preventDefault();
    e.stopPropagation();
  }

  function openProjectMenu(): void {
    const r = root?.getBoundingClientRect();
    menu = { x: (r?.left ?? 0) + 16, y: (r?.top ?? 0) + 8 };
  }

  function onkeydown(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    if ((e.target as HTMLElement).closest('input, [role="menu"], [data-testid="overview-detail"]')) return;
    switch (e.key) {
      case 'j':
      case 'ArrowDown':
        step(1);
        break;
      case 'k':
      case 'ArrowUp':
        step(-1);
        break;
      case 'Enter':
        if ((e.target as HTMLElement).closest('button.fold, .k-empty')) return; // these act on their own Enter
        if (cur) void openRow(cur);
        else if (projCur) startIn(projCur.id);
        break;
      case 'i':
        idleOpen = !idleOpen;
        break;
      case '/':
        filtering = true;
        queueMicrotask(() => filterEl?.focus());
        break;
      case 'p':
        openProjectMenu();
        break;
      case 'r':
        root?.querySelector<HTMLInputElement>('[data-testid="claude-reply"]')?.focus();
        break;
      case 'Escape':
        // Nothing to clear: leave Esc to the view's own unfocus.
        if (!overviewFilter.text && !overviewFilter.project) return;
        clearOverviewFilter();
        break;
      default: {
        // `1`–`9` answer the selected session's question (#580). Behind Claude's own prompt (needs_input) the
        // digit goes raw to its menu, as Claude's prompt takes it, and only when the tail shows that option.
        const s = cur?.session;
        if (!s || !/^[1-9]$/.test(e.key)) return;
        const key = e.key;
        // One answer at a time: a held or repeated key must not type the option again.
        if (inflight.has(s.id)) break;
        if (s.status === 'needs_input') {
          if (!questionOf(s))
            void inflight.track(s.id, async () => {
              const menu = detectMenu(await sessionTextTail({ id: s.id, max_lines: 20 }).catch(() => ''));
              if (menu?.some((o) => o.key === key))
                await sessionWrite(s.id, key).catch((err: unknown) =>
                  toasts.error(err, t('Sending to the session failed')),
                );
            });
        } else {
          const option = questionOf(s)?.options[Number(key) - 1];
          if (option) void inflight.track(s.id, () => answer(s.id, option));
          else return;
        }
      }
    }
    e.preventDefault();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<section
  class="k-listpane overview"
  data-testid="overview-pane"
  bind:this={root}
  use:onStop={stopSelected}
  tabindex="0"
  role="group"
  aria-label={t('Overview')}
  {onkeydown}
>
  {#if filtering || overviewFilter.text}
    <input
      class="k-filter filter"
      data-testid="overview-filter"
      bind:this={filterEl}
      bind:value={overviewFilter.text}
      placeholder={t('Filter by title, ticket or project (/)')}
      aria-label={t('Filter')}
      onkeydown={filterKeys}
      onblur={() => (filtering = false)}
    />
  {/if}
  <div class="list" data-testid="overview-list">
    {#each lines as l (l.key)}
      <div class="line" animate:glide={{ duration: DURATION.move }}>
        {#if l.type === 'caption'}
          <h2 class="k-caption caption" data-testid="overview-group" data-state={l.state}>
            {t(STATE_WORD[l.state])} <span class="k-num">{l.count}</span>
          </h2>
        {:else if l.type === 'fold'}
          <button
            type="button"
            class="k-caption caption fold"
            data-testid="overview-group"
            data-state="finished"
            aria-expanded={idleShown}
            onclick={() => (idleOpen = !idleOpen)}
          >
            <Icon name={idleShown ? 'chevron-down' : 'chevron-right'} size={14} />
            {tn('{n} finished', '{n} finished', l.count)}
          </button>
        {:else}
          <OverviewRow
            row={l.row}
            selected={cur?.id === l.row.id}
            tint={fresh.has(l.row.id)}
            elapsed={elapsed(clock.now - l.row.at)}
            now={clock.now}
            onselect={() => {
              selId = l.row.id;
              root?.focus();
            }}
            onopen={() => void openRow(l.row)}
            onmenu={(e) => {
              selId = l.row.id;
              if (rowItems(l.row).length) rowMenu = { row: l.row, x: e.clientX, y: e.clientY };
            }}
            ontinted={() => fresh.delete(l.row.id)}
          />
        {/if}
      </div>
    {/each}
    {#if lines.length === 0}
      {#if filtered}
        <EmptyState icon={ICON_FOR.overview} title={t('No session matches "{query}".', { query })}>
          {#snippet actions()}
            <Button
              size="sm"
              chord="Escape"
              onclick={() => {
                clearOverviewFilter();
                root?.focus();
              }}>{t('Clear filter')}</Button
            >
          {/snippet}
        </EmptyState>
      {:else if firstRun}
        <EmptyState
          icon={ICON_FOR.project}
          title={t('Add a project to start.')}
          body={t('Pick a folder with a git repository. Kelta finds its repos and remotes.')}
        >
          {#snippet actions()}
            <Button variant="primary" onclick={() => ui.openSheet('project_new')}
              >{t('Add project...')}</Button
            >
            <button type="button" class="k-link" onclick={() => void dispatch('claude.setup')}
              >{t('Set up with Claude')}</button
            >
          {/snippet}
        </EmptyState>
      {:else}
        <EmptyState
          icon={ICON_FOR.overview}
          title={t('Nothing running.')}
          body={captureChord
            ? t('Press {chord} to start Claude in a project.', {
                chord: formatChord(captureChord).join(currentPlatform() === 'macos' ? '' : '+'),
              })
            : undefined}
        />
        <ul class="projects" aria-label={t('Projects')}>
          {#each emptyProjects as p (p.id)}
            <li>
              <button
                type="button"
                tabindex="-1"
                class="prow"
                class:selected={p.id === projCur?.id}
                aria-current={p.id === projCur?.id ? 'true' : undefined}
                data-testid="overview-project"
                data-project={p.id}
                style:--project-color={resolveProjectColor(p.color) ?? 'var(--k-line-strong)'}
                onclick={() => startIn(p.id)}
              >
                <span class="chip" aria-hidden="true"></span><span class="name">{p.name}</span>
              </button>
            </li>
          {/each}
        </ul>
      {/if}
    {/if}
  </div>
  {#if cur?.session}
    <OverviewDetail
      row={cur}
      session={cur.session}
      onopen={() => cur && void openRow(cur)}
      onleave={() => root?.focus()}
    />
  {/if}
</section>
{#if rowMenu}
  {@const target = rowMenu}
  <Menu
    items={rowItems(target.row)}
    x={target.x}
    y={target.y}
    label={t('Row actions')}
    onselect={(id) =>
      id === 'stop'
        ? stopRow(target.row, target)
        : target.row.session && runStopItem(id, target.row.session.id, target)}
    onclose={() => {
      rowMenu = null;
      root?.focus();
    }}
  />
{/if}
{#if menu}
  <Menu
    x={menu.x}
    y={menu.y}
    label={t('Filter by project')}
    items={[
      { id: '', label: t('All projects') },
      ...projects.openProjects.map((p) => ({ id: p.id, label: p.name })),
    ]}
    onselect={(id) => {
      overviewFilter.project = id || null;
      menu = null;
      root?.focus();
    }}
    onclose={() => {
      menu = null;
      root?.focus();
    }}
  />
{/if}

<style>
  /* List left, the selection's detail right (#580). */
  .overview {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto minmax(0, 1fr);
  }
  .list {
    grid-column: 1;
    grid-row: 2;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable; /* no width shift when 200 rows overflow */
    padding: var(--k-s2) var(--k-s3);
  }
  .caption {
    display: flex;
    align-items: center;
    gap: var(--k-s1);
    height: 28px;
    padding: 0 var(--k-s3);
    margin: 0;
    color: var(--k-fg-muted);
  }
  .fold {
    width: 100%;
    border: 0;
    background: transparent;
    text-align: left;
  }
  .filter {
    grid-column: 1;
    grid-row: 1;
    margin: var(--k-s2) var(--k-s3) 0;
  }
  .projects {
    margin: 0;
    padding: 0 var(--k-space-6);
    max-width: 480px;
    list-style: none;
  }
  .prow {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    width: 100%;
    height: var(--k-h-sidebar-row);
    padding: 0 var(--k-s3);
    border: 0;
    border-radius: var(--k-r-control);
    background: transparent;
    color: inherit;
    text-align: left;
  }
  .prow:hover {
    background: var(--k-bg-hover);
  }
  .prow.selected {
    background: var(--k-bg-selected-row);
  }
  .chip {
    flex: none;
    width: 4px;
    height: 14px;
    border-radius: 1px;
    background: var(--project-color);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
