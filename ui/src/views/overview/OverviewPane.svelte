<script lang="ts">
  // The Overview (DIRECTION #570 §5.1): every Claude session and workflow run across open projects, by state.
  import type { PaneProps } from '$app/registry';
  import { untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';

  import { t, tn } from '$lib/i18n/index.svelte';
  import { sessionTextTail, sessionWrite } from '$lib/ipc/commands';
  import type { ProjectId } from '$lib/gen';
  import { STATE_WORD, stateOfOutside, stateOfRun, stateOf, type RunState } from '$lib/state';
  import { projects, sessions, toasts, work, workflowRuns } from '$lib/stores';
  import { inflight } from '$lib/stores/inflight.svelte';
  import { Button, Icon, Menu } from '$lib/ui';
  import { DURATION, glide } from '$lib/ui/motion';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { elapsed, sessionTitle } from '../../shell/labels';
  import { openView, revealSession } from '../../shell/nav';
  import { answer } from '../../shell/peek.svelte';
  import { detectMenu } from '../../shell/peekMenu';
  import { jumpOutside } from '../inbox/now';
  import { questionOf } from '../work/phase';
  import { REFRESH_MS } from '../workflows/board';
  import { clearOverviewFilter, overviewFilter } from './filter.svelte';
  import { filterRows, groupRows, listedSessions, projectOfCwd, type OverviewRow as Row } from './overview';
  import OverviewDetail from './OverviewDetail.svelte';
  import OverviewRow from './OverviewRow.svelte';

  let { focused, visible: shown }: PaneProps<'overview'> = $props();

  const isOpen = (id: ProjectId) => projects.byId(id)?.open === true;

  // The rows without their state clock: `first` is the fallback when this window never saw another state.
  const base = $derived<(Omit<Row, 'at'> & { first: number })[]>([
    ...listedSessions(sessions.all, isOpen).map((s) => {
      const key = (s.work_item_id && work.get(s.work_item_id)?.ticket?.key) || null;
      const name = sessionTitle(s);
      return {
        id: s.id,
        state: stateOf(s),
        title: key && name.startsWith(key) ? name.slice(key.length).trim() || name : name,
        key,
        project: projects.byId(s.project_id),
        first: Date.parse(s.created_at),
        session: s,
        outside: null,
        run: null,
      };
    }),
    ...sessions.elsewhere.map((o) => ({
      id: o.id,
      state: stateOfOutside(o),
      title: o.title,
      key: o.ticket?.key ?? null,
      project: projectOfCwd(projects.list, o.cwd),
      first: Date.parse(o.updated_at),
      session: null,
      outside: o,
      run: null,
    })),
    ...workflowRuns.list.map((run) => ({
      id: run.run_id, // `wf_…`: never a session id or uuid
      state: stateOfRun(run, sessions.all),
      title: run.title ?? run.workflow,
      key: run.ticket_key ?? (run.ticket_number != null ? `#${run.ticket_number}` : null),
      project: run.project_id ? projects.byId(run.project_id) : null,
      first: run.ended_at_ms ?? run.started_at_ms,
      session: sessions.all.find((s) => s.claude?.session_uuid === run.session_uuid) ?? null,
      outside: null,
      run,
    })),
  ]);

  // Rows that just entered Needs you: the tint plays once.
  const fresh = new SvelteSet<string>();
  const clock = stateClock(
    () => base.map((r) => [r.id, r.state, r.first] as const),
    (id, state) => state === 'needs' && fresh.add(id),
    60_000,
  );
  const rows = $derived(base.map((r) => ({ ...r, at: clock.since.get(r.id)?.at ?? r.first })));

  // The runs (#579): a re-armed one-shot while Overview shows (no intervals, ARCHITECTURE §13), the board's interval.
  let tick = $state(0);
  $effect(() => {
    if (!shown) return;
    void tick;
    untrack(() => void workflowRuns.load());
    const timer = setTimeout(() => (tick += 1), REFRESH_MS);
    return () => clearTimeout(timer);
  });

  const groups = $derived(groupRows(filterRows(rows, overviewFilter.text, overviewFilter.project)));
  let idleOpen = $state(false);

  type Line = { key: string } & (
    | { type: 'caption'; state: RunState; count: number }
    | { type: 'fold'; count: number }
    | { type: 'row'; row: Row }
  );
  const lines = $derived<Line[]>(
    groups.flatMap((g): Line[] => {
      const rs = g.rows.map((row): Line => ({ key: `r:${row.id}`, type: 'row', row }));
      return g.state === 'idle'
        ? [{ key: 'fold', type: 'fold', count: g.rows.length }, ...(idleOpen ? rs : [])]
        : [{ key: `c:${g.state}`, type: 'caption', state: g.state, count: g.rows.length }, ...rs];
    }),
  );
  const visible = $derived(lines.flatMap((l) => (l.type === 'row' ? [l.row] : [])));

  let selId = $state<string | null>(null);
  // A selected row that leaves the list (`e` on a Done row) hands the selection to the row now at its index.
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

  $effect(() => {
    if (focused && !filtering && !menu && root && !root.contains(document.activeElement))
      root.focus({ preventScroll: true });
  });

  function step(delta: number): void {
    if (visible.length === 0) return;
    const at = cur ? visible.indexOf(cur) : -1;
    const next = visible[Math.min(visible.length - 1, Math.max(0, at + delta))];
    if (!next) return;
    selId = next.id;
    root?.querySelector(`[data-id="${CSS.escape(next.id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  // revealSession leaves the view (activateProject) and focuses the session's pane; a run with no session lands on Workflows, that run selected (#579).
  async function open(r: Row): Promise<void> {
    if (r.session) await revealSession(r.session.id);
    else if (!r.run) await jumpOutside(r.id);
    else openView('workflows', r.run.run_id);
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
        if ((e.target as HTMLElement).closest('button.fold')) return; // the fold toggles itself
        if (cur) void open(cur);
        break;
      case 'e':
        if (cur?.session)
          sessions
            .markSeen(cur.session.id)
            .catch((err: unknown) => toasts.error(err, t('Marking the session seen failed')));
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
        // digit goes raw to its menu, as the peek does, and only when the tail shows that option.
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
      aria-label={t('Filter sessions')}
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
            data-state="idle"
            aria-expanded={idleOpen}
            onclick={() => (idleOpen = !idleOpen)}
          >
            <Icon name={idleOpen ? 'chevron-down' : 'chevron-right'} size={14} />
            {tn('{n} idle', '{n} idle', l.count)}
          </button>
        {:else}
          <OverviewRow
            row={l.row}
            selected={cur?.id === l.row.id}
            tint={fresh.has(l.row.id)}
            elapsed={elapsed(clock.now - l.row.at)}
            onselect={() => {
              selId = l.row.id;
              root?.focus();
            }}
            onopen={() => void open(l.row)}
            ontinted={() => fresh.delete(l.row.id)}
          />
        {/if}
      </div>
    {/each}
    {#if lines.length === 0}
      {#if overviewFilter.text || overviewFilter.project}
        <p class="empty">
          {t('No matching session')}
          <Button size="sm" chord="Escape" onclick={clearOverviewFilter}>{t('Clear filter')}</Button>
        </p>
      {:else}
        <p class="empty">{t('No Claude session')}</p>
      {/if}
    {/if}
  </div>
  {#if cur?.session}
    <OverviewDetail
      row={cur}
      session={cur.session}
      onopen={() => cur && void open(cur)}
      onleave={() => root?.focus()}
    />
  {/if}
</section>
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
  .empty {
    padding: var(--k-s4);
    color: var(--k-fg-muted);
  }
</style>
