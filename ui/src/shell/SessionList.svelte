<script lang="ts">
  import { tick } from 'svelte';

  import { dispatch } from '$lib/actions';
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId } from '$lib/gen';
  import { STATE_MARK } from '$lib/state';
  import { ui } from '$lib/stores';
  import { LineSwatch, type MenuItem } from '$lib/ui';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { openOf, shownState, wordOf } from '../views/home/lanes';
  import { isRunRow, kindOf, tabOfRow, type HomeRow } from '../views/home/rows';
  import { canMakeWorkItem } from '../views/work/live';
  import { columnBase, columnLanes, holdColumn, releaseColumn } from './column.svelte';
  import { attachTab, detachTab, openColumnRow, requestCloseTab } from './nav';
  import { droppedOutside, paneDrag } from './paneDrag.svelte';
  import { focusPage, sidebar } from './sidebar-state.svelte';
  import { runStopItem, stopItems } from './stop.svelte';

  let {
    closeProject,
    onmenu,
  }: {
    closeProject: (id: ProjectId) => Promise<void>;
    onmenu: (m: { items: MenuItem[]; x: number; y: number; onselect: (id: string) => void }) => void;
  } = $props();

  const now = () => clock.now;
  const base = $derived(columnBase(now()));
  const clock = stateClock(() => base.map((r) => [r.id, r.state, r.since] as const), undefined, 60_000);
  const live = $derived(columnLanes(base, clock.now));

  let over = $state(false);
  let list = $state<HTMLElement>();
  let rowDrag = $state<string | null>(null);
  let rowOver = $state<string | null>(null);
  let listOver = $state(false);

  const hold = (): void => holdColumn(live);
  const release = (): void => {
    if (!over && !list?.contains(document.activeElement)) releaseColumn();
  };

  const groups = $derived(
    live
      .map((l) => ({ key: l.key, name: l.project?.name ?? t('No project'), rows: openOf(l) }))
      .filter((g) => g.rows.length),
  );
  const byId = $derived(new Map(groups.flatMap((g) => g.rows).map((r) => [r.id, r])));
  const flat = $derived(groups.flatMap((g) => g.rows.map((r) => r.id)));

  let revealed: string | null = null;
  $effect(() => {
    const id = ui.pageRow;
    void flat;
    if (!id || id === revealed) return;
    void tick().then(() => {
      const el = list?.querySelector('[aria-current="page"]');
      if (!el) return;
      el.scrollIntoView?.({ block: 'nearest' });
      revealed = id;
    });
  });

  let focused: string | null = null;
  let before: string[] = [];
  $effect(() => {
    const now = flat;
    const gone = focused && !now.includes(focused) ? focused : null;
    const at = gone ? before.indexOf(gone) : -1;
    const left =
      at < 0
        ? null
        : (before.slice(0, at).findLast((id) => now.includes(id)) ??
          before.slice(at + 1).find((id) => now.includes(id)));
    before = now;
    if (!gone) return;
    focused = null;
    if (document.activeElement !== document.body) return;
    void tick().then(() => {
      const row = left && list?.querySelector<HTMLElement>(`[data-id="${CSS.escape(left)}"]`);
      if (row) row.focus();
      else focusPage();
    });
  });

  async function open(r: HomeRow): Promise<void> {
    const head = (r.launcher && byId.get(r.launcher)) || r;
    if (head.id !== ui.pageRow) await openColumnRow(head);
    sidebar.overlay = false;
    await tick();
    if (head.terminal == null) focusPage();
  }

  const tabOf = (r: HomeRow) => (isRunRow(r) ? null : tabOfRow(r));

  function items(r: HomeRow): MenuItem[] {
    const s = isRunRow(r) ? null : r.session;
    const at = tabOf(r);
    const out: MenuItem[] = [
      ...(at
        ? [
            { id: 'close', label: t('Close'), icon: 'x' },
            at.tab.detached
              ? { id: 'attach', label: t('Move back to main window'), icon: 'app-window' }
              : { id: 'detach', label: t('Move to new window'), icon: 'app-window' },
          ]
        : []),
      ...(s && canMakeWorkItem(s)
        ? [{ id: 'make_work', label: t('Make this a work item'), icon: 'git-branch' }]
        : []),
    ];
    out.push(...stopItems(s, out.length > 0, false));
    if (r.project && !r.project.builtin)
      out.push({ id: 'close_project', label: t('Close project'), icon: 'x', separator: out.length > 0 });
    return out;
  }

  function select(r: HomeRow, id: string, at: { x: number; y: number }): void {
    const s = isRunRow(r) ? null : r.session;
    const place = tabOf(r);
    if (s && runStopItem(id, s.id, at)) return;
    if (id === 'close' && place) void requestCloseTab(place.project, place.tab.id);
    else if (id === 'detach' && place) void detachTab(place.project, place.tab.id);
    else if (id === 'attach' && place) void attachTab(place.project, place.tab.id);
    else if (id === 'make_work' && s) void dispatch('session.make_work', { session_id: s.id });
    else if (id === 'close_project' && r.project) void closeProject(r.project.id);
  }
</script>

<ul
  class="scroll"
  class:pane-target={listOver && paneDrag.current}
  data-testid="sidebar-list"
  bind:this={list}
  ondragover={(e) => {
    if (!paneDrag.current) return;
    listOver = !e.defaultPrevented;
    e.preventDefault();
  }}
  ondragleave={(e) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) listOver = false;
  }}
  ondrop={(e) => {
    listOver = false;
    const from = paneDrag.current;
    if (!from) return;
    e.preventDefault();
    paneDrag.drop(from.projectId, { tabId: null });
  }}
  onpointerenter={() => {
    over = true;
    hold();
  }}
  onpointerleave={() => {
    over = false;
    release();
  }}
  onfocusin={(e) => {
    hold();
    focused = (e.target as HTMLElement).dataset.id ?? null;
  }}
  onfocusout={(e) => {
    const row = e.target as HTMLElement;
    if (!list?.contains(e.relatedTarget as Node | null))
      queueMicrotask(() => {
        if (row.isConnected && !list?.contains(document.activeElement)) focused = null;
        release();
      });
  }}
>
  {#each groups as g (g.key)}
    <li class="group">
      <h3 class="head" data-testid="sidebar-project" id="sidebar-project-{g.key || 'none'}">{g.name}</h3>
      <ul aria-labelledby="sidebar-project-{g.key || 'none'}">
        {#each g.rows as r (r.id)}
          {@const word = wordOf(r)}
          {@const text = [r.key, r.title].filter(Boolean).join(' ')}
          {@const current = r.id === ui.pageRow}
          {@const parent = r.launcher ? byId.get(r.launcher) : undefined}
          {@const muted = !!parent && !kindOf(r)}
          {@const place = tabOf(r)}
          {@const state = r.terminal ?? (word ? t(word) : '')}
          {@const label = state
            ? t('{title}, {project}, {state}', { title: text, project: g.name, state })
            : t('{title}, {project}', { title: text, project: g.name })}
          <li
            class:pane-over={rowOver === r.id && paneDrag.current && paneDrag.current.tabId !== place?.tab.id}
          >
            <button
              type="button"
              data-nav
              class="item"
              class:active={current}
              class:nested={!!parent}
              class:muted
              data-nested={!!parent || undefined}
              draggable={place ? 'true' : undefined}
              title={text}
              aria-label={parent
                ? `${label}, ${t('launched by {session}', { session: parent.title })}`
                : label}
              aria-current={current ? 'page' : undefined}
              data-testid="sidebar-session"
              data-id={r.id}
              data-project-id={r.project?.id}
              data-tab-id={place?.tab.id}
              data-work-id={r.item?.id}
              data-state={shownState(r)}
              onclick={() => void open(r)}
              onauxclick={(e) => {
                if (e.button !== 1 || !place) return;
                e.preventDefault();
                void requestCloseTab(place.project, place.tab.id);
              }}
              onmousedown={(e) => {
                if (e.button === 1) e.preventDefault();
              }}
              ondragstart={(e) => {
                rowDrag = r.id;
                e.dataTransfer?.setData('text/plain', place?.tab.id ?? r.id);
              }}
              ondragover={(e) => {
                if (!place || paneDrag.current?.projectId !== place.project) return;
                e.preventDefault();
                rowOver = r.id;
              }}
              ondragleave={() => (rowOver = null)}
              ondrop={(e) => {
                if (!place || paneDrag.current?.projectId !== place.project) return;
                e.preventDefault();
                rowOver = null;
                paneDrag.drop(place.project, { tabId: place.tab.id });
              }}
              ondragend={(e) => {
                if (rowDrag && place && droppedOutside(e)) void detachTab(place.project, place.tab.id);
                rowDrag = null;
                rowOver = null;
              }}
              oncontextmenu={(e) => {
                e.preventDefault();
                {
                  const its = items(r);
                  const at = { x: e.clientX, y: e.clientY };
                  if (its.length) onmenu({ items: its, ...at, onselect: (id) => select(r, id, at) });
                }
              }}
            >
              <LineSwatch color={r.project?.color} />
              <span class="name">{text}</span>
              {#if r.terminal != null}<span class="status" data-testid="sidebar-session-kind"
                  >{r.terminal}</span
                >{:else if word}<span
                  class="status"
                  data-testid="sidebar-session-status"
                  data-mark={STATE_MARK[shownState(r)]}>{t(word)}</span
                >{/if}
            </button>
          </li>
        {/each}
      </ul>
    </li>
  {:else}
    <li class="empty" data-testid="sidebar-empty">{t('No open sessions')}</li>
  {/each}
</ul>

<style>
  li > .item.nested {
    padding-left: var(--k-s5);
  }

  .item.muted .name {
    color: var(--k-sign-ink-2);
  }

  li.pane-over,
  .scroll.pane-target {
    border-radius: var(--k-r-control);
    box-shadow: inset 0 0 0 2px var(--k-accent);
  }

  .head {
    margin: var(--k-s2) 0 0;
    padding: 0 var(--k-s3);
    overflow: hidden;
    color: var(--k-sign-ink-2);
    font-size: 12px;
    font-weight: normal;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .empty {
    padding: 0 var(--k-s3);
    color: var(--k-sign-ink-2);
    font-size: 12px;
  }

  .status {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--k-sign-ink-2);
    font-size: 12px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status[data-mark='needs'] {
    color: var(--k-sign-needs);
  }

  .status[data-mark='failed'] {
    color: var(--k-sign-failed);
  }
</style>
