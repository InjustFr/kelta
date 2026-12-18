<script lang="ts">
  import { tick } from 'svelte';

  import { dispatch } from '$lib/actions';
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId } from '$lib/gen';
  import { STATE_MARK } from '$lib/state';
  import { ui } from '$lib/stores';
  import { LineSwatch, Menu, type MenuItem } from '$lib/ui';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { type Lane, lanes, openOf, shownState, wordOf } from '../views/home/lanes';
  import { homeRows, isRunRow, sectionOf, type HomeRow } from '../views/home/rows';
  import { openPage } from '../views/session/page';
  import { canMakeWorkItem } from '../views/work/live';
  import { railProjects } from './nav';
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
  const base = $derived(homeRows(now()).map((r): HomeRow => ({ ...r, at: r.since })));
  const clock = stateClock(() => base.map((r) => [r.id, r.state, r.since] as const), undefined, 60_000);
  const rail = $derived(railProjects());
  const live = $derived(lanes(base, rail, clock.now));
  const ids = (ls: Lane[]) => ls.flatMap((l) => openOf(l).map((r) => r.id));

  let held = $state<string[] | null>(null);
  let heldIn = $state(new Map<string, string>());
  let over = $state(false);
  let list = $state<HTMLElement>();

  const hold = (): void => {
    if (held) return;
    heldIn = new Map(live.flatMap((l) => openOf(l).map((r): [string, string] => [r.id, sectionOf(r)])));
    held = ids(live);
  };
  const release = (): void => {
    if (!over && !list?.contains(document.activeElement)) held = null;
  };

  const groups = $derived(
    (held ? lanes(base, rail, clock.now, held, heldIn) : live)
      .map((l) => ({ key: l.key, name: l.project?.name ?? t('No project'), rows: openOf(l) }))
      .filter((g) => g.rows.length),
  );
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
    if (r.id !== ui.pageRow) openPage(r);
    sidebar.overlay = false;
    await tick();
    focusPage();
  }

  function items(r: HomeRow): MenuItem[] {
    const s = isRunRow(r) ? null : r.session;
    const out: MenuItem[] =
      s && canMakeWorkItem(s)
        ? [{ id: 'make_work', label: t('Make this a work item'), icon: 'git-branch' }]
        : [];
    out.push(...stopItems(s, out.length > 0, false));
    if (r.project && !r.project.builtin)
      out.push({ id: 'close_project', label: t('Close project'), icon: 'x', separator: out.length > 0 });
    return out;
  }

  function select(r: HomeRow, id: string, at: { x: number; y: number }): void {
    const s = isRunRow(r) ? null : r.session;
    if (s && runStopItem(id, s.id, at)) return;
    if (id === 'make_work' && s) void dispatch('session.make_work', { session_id: s.id });
    else if (id === 'close_project' && r.project) void closeProject(r.project.id);
  }
</script>

<ul
  class="scroll"
  data-testid="sidebar-list"
  bind:this={list}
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
          <li>
            <button
              type="button"
              data-nav
              class="item"
              class:active={current}
              title={text}
              aria-label={word
                ? t('{title}, {project}, {state}', { title: text, project: g.name, state: t(word) })
                : t('{title}, {project}', { title: text, project: g.name })}
              aria-current={current ? 'page' : undefined}
              data-testid="sidebar-session"
              data-id={r.id}
              data-state={shownState(r)}
              onclick={() => void open(r)}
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
              {#if word}<span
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
