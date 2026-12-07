<script lang="ts">
  import { onMount } from 'svelte';

  import { t, tn } from '$lib/i18n/index.svelte';

  import { dispatch } from '$lib/actions';
  import type { ProjectId, ProjectInfo, SessionInfo, Tab } from '$lib/gen';
  import {
    layout,
    projects,
    sessions,
    settings,
    toasts,
    ui,
    workflowRuns,
    type GlobalView,
  } from '$lib/stores';
  import { isRunning, STATE_WORD, stateOf, stateOfRun } from '$lib/state';
  import { resolveProjectColor } from '$lib/theme';
  import { appInfo } from '$lib/ipc';
  import { frames } from '$lib/terminal/raf';
  import { Icon, IconButton, Menu, StateIcon, type MenuItem } from '$lib/ui';
  import { currentPlatform, formatChord } from '$lib/ui/format';
  import { ICON_FOR } from '$lib/ui/icons';
  import { stateClock } from '$lib/ui/stateClock.svelte';

  import { stateCounts } from '../views/overview/overview';
  import { claudeSlots } from '../views/work/batch.svelte';
  import { canMakeWorkItem } from '../views/work/live';
  import { confirms } from './confirm.svelte';
  import { flushJump } from './jumplist';
  import { chordFor, elapsed, sessionIcon, sessionTitle } from './labels';
  import {
    activateProject,
    attachTab,
    backgroundSessions,
    detachTab,
    liveSessionsOfTab,
    openRow,
    openView,
    railProjects,
    requestCloseTab,
    selectRow,
    sidebarRows,
    tabIcon,
    tabState,
    tabTitle,
    VIEW_NAMES,
  } from './nav';
  import { droppedOutside, paneDrag } from './paneDrag.svelte';
  import { SIDEBAR_MAX, SIDEBAR_MIN, sidebar } from './sidebar-state.svelte';
  import { updates } from './updates.svelte';
  import { latestWindow } from './usage';

  const rail = $derived(railProjects());
  const reorderable = $derived(rail.filter((p) => !p.builtin));
  // `project.goto.N` index of each tab row.
  const index = $derived(new Map(sidebarRows().map((r, i) => [`${r.project}/${r.tab.id}`, i + 1])));

  // The badges: Needs you and Failed of the rows Overview lists (#575, its runs included #579), and the runs isRunning (the board's running, board.ts workflowList).
  const counts = $derived(
    stateCounts(
      sessions.all,
      sessions.elsewhere,
      workflowRuns.list,
      (id) => projects.byId(id)?.open === true,
    ),
  );
  const needs = $derived(counts.needs);
  const failed = $derived(counts.failed);
  const running = $derived(workflowRuns.list.filter((r) => isRunning(stateOfRun(r, sessions.all))).length);

  // The footer line (DIRECTION §4.7): what the status bar said, `Claude 3/4 · 5h 41%`.
  const slots = $derived(claudeSlots());
  const five = $derived(latestWindow(sessions.all, 'five_hour'));
  const usage = $derived(
    [
      slots.live || slots.queued ? `Claude ${slots.live}${slots.max ? `/${slots.max}` : ''}` : '',
      slots.queued ? t('{n} queued', { n: slots.queued }) : '',
      five ? `${t('5h')} ${Math.round(five.used_percentage)}%` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  );

  // macOS custom chrome: the traffic lights sit over the sidebar's top 40px.
  let lights = $state(false);
  onMount(() => {
    if (currentPlatform() === 'macos')
      appInfo()
        .then((i) => (lights = i.decorations === 'custom'))
        .catch(() => {});
  });

  // ---- elapsed time of a Working or Needs you row ----

  const states = $derived(
    new Map(
      railProjects().flatMap((p) =>
        (layout.get(p.id)?.tabs ?? []).map((tab) => [`${p.id}/${tab.id}`, tabState(tab)] as const),
      ),
    ),
  );
  const clock = stateClock(() => states);

  // ---- menus and drags (the rail's) ----

  let menu = $state<{ project: ProjectInfo; x: number; y: number } | null>(null);
  let rowMenu = $state<{
    project: ProjectId;
    tab: Tab;
    session: SessionInfo | null;
    x: number;
    y: number;
  } | null>(null);
  let dragId = $state<string | null>(null);
  let overId = $state<string | null>(null);
  // A row dragged out of the window moves to its own window; rows keep their order (#430).
  let rowDrag = $state<{ project: ProjectId; tab: string } | null>(null);
  let rowOver = $state<string | null>(null);
  // A pane dragged over a group but not over one of its rows: dropping opens it in a new tab.
  let groupOver = $state<ProjectId | null>(null);
  let openBg = $state<Record<string, boolean>>({});

  function menuItems(p: ProjectInfo): MenuItem[] {
    const index = reorderable.findIndex((x) => x.id === p.id);
    const items: MenuItem[] = [
      { id: 'settings', label: t('Project settings…'), icon: 'settings' },
      { id: 'add', label: t('Add project'), icon: 'plus' },
    ];
    if (!p.builtin) {
      items.push(
        { id: 'up', label: t('Move up'), icon: 'arrow-up', disabled: index <= 0, separator: true },
        { id: 'down', label: t('Move down'), icon: 'arrow-down', disabled: index >= reorderable.length - 1 },
        { id: 'close', label: t('Close project'), icon: 'x', separator: true },
        { id: 'close_kill', label: t('Close and stop sessions'), icon: 'square', danger: true },
        { id: 'remove', label: t('Remove project…'), icon: 'trash', danger: true },
      );
    }
    return items;
  }

  async function onMenu(p: ProjectInfo, id: string): Promise<void> {
    try {
      switch (id) {
        case 'settings':
          await dispatch('settings.open', { section: 'projects', project_id: p.id });
          break;
        case 'add':
          await dispatch('project.new');
          break;
        case 'up':
        case 'down':
          await reorder(p.id, indexOf(p.id) + (id === 'up' ? -1 : 1));
          break;
        case 'close':
          await closeProject(p, false);
          break;
        case 'close_kill': {
          const n = sessions.forProject(p.id).filter((s) => s.lifecycle === 'live').length;
          const answer = await confirms.ask({
            title: t('Close {name} and stop its sessions?', { name: p.name }),
            body: tn(
              '{n} running session will be terminated.',
              '{n} running sessions will be terminated.',
              n,
            ),
            tone: 'danger',
            actions: [{ id: 'stop', label: t('Close and stop sessions'), variant: 'danger' }],
          });
          if (answer === 'stop') await closeProject(p, true);
          break;
        }
        case 'remove': {
          const answer = await confirms.ask({
            title: t('Remove {name}?', { name: p.name }),
            body: t('The project configuration is moved to projects/.trash. Running sessions keep running.'),
            tone: 'danger',
            actions: [{ id: 'remove', label: t('Remove project'), variant: 'danger' }],
          });
          if (answer === 'remove') {
            const wasActive = p.active;
            await projects.remove(p.id, false);
            if (wasActive) fallbackActive();
          }
          break;
        }
      }
    } catch (err) {
      toasts.error(err, t('Project action failed'));
    }
  }

  function fallbackActive(): void {
    const next = railProjects()[0];
    if (next) void activateProject(next.id);
  }

  async function closeProject(p: ProjectInfo, kill: boolean): Promise<void> {
    const wasActive = p.active;
    await projects.close(p.id, kill);
    if (wasActive) fallbackActive();
  }

  /** Moves `fromId` to `toIndex` among the reorderable projects; out of range does nothing. */
  async function reorder(fromId: string, toIndex: number): Promise<void> {
    const ids = reorderable.map((p) => p.id);
    const at = ids.indexOf(fromId);
    if (at < 0 || toIndex < 0 || toIndex >= ids.length) return;
    ids.splice(toIndex, 0, ...ids.splice(at, 1));
    await applyOrder(ids);
  }

  const indexOf = (id: string) => reorderable.findIndex((p) => p.id === id);

  /** Writes the new order of the reorderable projects back into the full list order. */
  async function applyOrder(orderedOpen: string[]): Promise<void> {
    const openSet = new Set(reorderable.map((p) => p.id));
    const queue = [...orderedOpen];
    const all = projects.list.map((p) => (openSet.has(p.id) ? (queue.shift() ?? p.id) : p.id));
    await projects.reorder(all);
  }

  async function onDrop(targetId: string): Promise<void> {
    const from = dragId;
    dragId = null;
    overId = null;
    if (!from || from === targetId) return;
    try {
      await reorder(from, indexOf(targetId));
    } catch (err) {
      toasts.error(err, t('Reordering projects failed'));
    }
  }

  function openMenu(e: MouseEvent, p: ProjectInfo): void {
    e.preventDefault();
    menu = { project: p, x: e.clientX, y: e.clientY };
  }

  function rowMenuItems(tab: Tab, session: SessionInfo | null): MenuItem[] {
    return [
      { id: 'close', label: t('Close'), icon: 'x' },
      tab.detached
        ? { id: 'attach', label: t('Move back to main window'), icon: 'app-window' }
        : { id: 'detach', label: t('Move to new window'), icon: 'app-window' },
      ...(session && canMakeWorkItem(session)
        ? [{ id: 'make_work', label: t('Make this a work item'), icon: 'git-branch' }]
        : []),
    ];
  }

  function onRowMenu(project: ProjectId, tab: Tab, id: string, session: SessionInfo | null): void {
    if (id === 'make_work' && session) void dispatch('session.make_work', { session_id: session.id });
    else if (id === 'close') void requestCloseTab(project, tab.id);
    else if (id === 'detach') void detachTab(project, tab.id);
    else if (id === 'attach') void attachTab(project, tab.id);
  }

  // ---- rows ----

  function isFront(project: ProjectId, tabId: string): boolean {
    return (
      !ui.view && !ui.settings && projects.activeId === project && layout.get(project)?.active_tab === tabId
    );
  }

  /** `label (Ctrl+Shift+K)`: the tooltip names the chord. */
  function tip(text: string, id: string): string {
    const c = chordFor(id);
    return c ? `${text} (${formatChord(c).join(currentPlatform() === 'macos' ? '' : '+')})` : text;
  }

  // ---- width: drag or arrow keys on the right edge (#362) ----

  let nav = $state<HTMLElement>();
  let dragging = $state(false);
  let dragX = 0;
  const dragKey = {};

  function onEdgeDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragX = sidebar.width; // a click without movement must not reuse a stale drag position
    dragging = true;
  }

  function onEdgeMove(e: PointerEvent): void {
    if (!dragging || !nav) return;
    dragX = e.clientX - nav.getBoundingClientRect().left;
    // One resize per frame: the terminals refit on every width change.
    frames.schedule(dragKey, () => sidebar.resize(dragX, false));
  }

  function onEdgeUp(e: PointerEvent): void {
    if (!dragging) return;
    dragging = false;
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    frames.cancel(dragKey);
    sidebar.resize(dragX);
  }

  function onEdgeKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    sidebar.resize(sidebar.width + (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 64 : 16));
  }

  /** Arrows move between entries; Enter is the button's native click. */
  function onNavKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...nav!.querySelectorAll<HTMLElement>('[data-nav]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  }
</script>

<!-- A global view (SPEC §1): shown outside any project; the active project stays as it is. -->
{#snippet place(view: GlobalView, icon: string, id: string)}
  {@const on = ui.view === view && !ui.settings}
  <button
    type="button"
    data-nav
    class="item"
    class:active={on}
    onclick={() => {
      flushJump(); // the place this click leaves is a stop on the way back, settled or not
      openView(view);
    }}
    aria-current={on ? 'page' : undefined}
    data-testid={`sidebar-${id}`}
  >
    <Icon name={icon} size={16} />
    <span class="name">{VIEW_NAMES[view]}</span>
    {#if view === 'overview'}
      {#if needs}<span class="badge needs k-num" data-testid="overview-needs"
          ><span class="k-visually-hidden">{t(STATE_WORD.needs)}</span> {needs}</span
        >{/if}
      {#if failed}<span class="badge failed k-num" data-testid="overview-failed"
          ><span class="k-visually-hidden">{t(STATE_WORD.failed)}</span> {failed}</span
        >{/if}
    {:else if view === 'workflows' && running}
      <span class="badge k-num" data-testid="workflows-running"
        ><span class="k-visually-hidden">{t('Running')}</span> {running}</span
      >
    {/if}
  </button>
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav
  class="sidebar"
  aria-label={t('Sidebar')}
  data-testid="sidebar"
  style:--w="{sidebar.width}px"
  bind:this={nav}
  onkeydown={onNavKey}
>
  <!-- Outside the scrolling body: the traffic lights never scroll away and the strip stays a drag handle. -->
  {#if lights}<div class="lights" data-tauri-drag-region></div>{/if}
  <!-- The body scrolls as a whole when the rows do not fit; the edge stays outside it, full height. -->
  <div class="body">
    <button
      type="button"
      data-nav
      class="item new"
      title={tip(t('New'), 'capture.open')}
      data-testid="sidebar-new"
      onclick={() => void dispatch('capture.open')}
    >
      <Icon name={ICON_FOR.new} size={16} />
      <span class="name">{t('New')}</span>
    </button>
    {@render place('overview', ICON_FOR.overview, 'overview')}
    {@render place('workflows', ICON_FOR.workflow, 'workflows')}

    {#if settings.trackerViews}
      <h2 class="caption-text k-caption">{t('Tracker')}</h2>
      {@render place('now', ICON_FOR.queue, 'inbox')}
      {@render place('tickets', ICON_FOR.ticket, 'tickets')}
      {@render place('reviews', ICON_FOR.pullRequest, 'reviews')}
    {/if}

    <h2 class="caption-text k-caption">{t('Projects')}</h2>
    <div class="scroll">
      {#each rail as p (p.id)}
        {@const tabs = layout.get(p.id)?.tabs ?? []}
        {@const bg = backgroundSessions(p.id)}
        <section
          class="group"
          class:pane-target={groupOver === p.id && paneDrag.current}
          aria-label={p.name}
          data-testid="sidebar-group"
          data-project-id={p.id}
          style:--project-color={resolveProjectColor(p.color) ?? 'var(--k-line-strong)'}
          ondragover={(e) => {
            if (paneDrag.current?.projectId !== p.id) return;
            groupOver = e.defaultPrevented ? null : p.id; // a row took it
            e.preventDefault();
          }}
          ondragleave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) groupOver = null;
          }}
          ondrop={(e) => {
            groupOver = null;
            if (paneDrag.current?.projectId !== p.id) return;
            e.preventDefault();
            paneDrag.drop(p.id, { tabId: null });
          }}
        >
          <!-- The caption: click folds the group, right-click = project menu, drag = reorder. -->
          <button
            type="button"
            data-nav
            class="item caption"
            class:over={overId === p.id && dragId !== p.id}
            title={p.name}
            aria-expanded={!sidebar.folded[p.id]}
            data-testid="sidebar-project"
            data-project-id={p.id}
            draggable={!p.builtin}
            onclick={() => (sidebar.folded[p.id] = !sidebar.folded[p.id])}
            oncontextmenu={(e) => openMenu(e, p)}
            ondragstart={(e) => {
              dragId = p.id;
              e.dataTransfer?.setData('text/plain', p.id);
              if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
            }}
            ondragover={(e) => {
              if (!dragId) return;
              e.preventDefault();
              overId = p.id;
            }}
            ondragleave={() => (overId = null)}
            ondrop={(e) => {
              e.preventDefault();
              void onDrop(p.id);
            }}
            ondragend={() => {
              dragId = null;
              overId = null;
            }}
          >
            <span class="chip" aria-hidden="true"></span><span class="name">{p.name}</span>
          </button>
          {#if !sidebar.folded[p.id]}
            <ul>
              {#each tabs as tab (tab.id)}
                {@const st = states.get(`${p.id}/${tab.id}`) ?? null}
                {@const n = index.get(`${p.id}/${tab.id}`)}
                {@const text = tabTitle(tab)}
                {@const active = isFront(p.id, tab.id)}
                <li
                  class:pane-over={rowOver === tab.id &&
                    paneDrag.current &&
                    paneDrag.current.tabId !== tab.id}
                >
                  <button
                    type="button"
                    data-nav
                    class="item tab-row"
                    class:active
                    title={n && n <= 9
                      ? tip(`${p.name} › ${text}`, `project.goto.${n}`)
                      : `${p.name} › ${text}`}
                    aria-current={active ? 'page' : undefined}
                    data-testid="sidebar-tab"
                    data-project-id={p.id}
                    data-tab-id={tab.id}
                    data-work-id={tab.work_item_id ?? undefined}
                    data-state={st ?? undefined}
                    draggable="true"
                    onclick={() => selectRow(p.id, tab.id)}
                    onauxclick={(e) => {
                      if (e.button !== 1) return;
                      e.preventDefault();
                      void requestCloseTab(p.id, tab.id);
                    }}
                    onmousedown={(e) => {
                      if (e.button === 1) e.preventDefault(); // no autoscroll on middle click
                    }}
                    oncontextmenu={(e) => {
                      e.preventDefault();
                      rowMenu = {
                        project: p.id,
                        tab,
                        session: liveSessionsOfTab(tab).find((s) => s.kind.type === 'claude') ?? null,
                        x: e.clientX,
                        y: e.clientY,
                      };
                    }}
                    ondragstart={(e) => {
                      rowDrag = { project: p.id, tab: tab.id };
                      e.dataTransfer?.setData('text/plain', tab.id);
                    }}
                    ondragover={(e) => {
                      if (paneDrag.current?.projectId !== p.id) return;
                      e.preventDefault();
                      rowOver = tab.id;
                    }}
                    ondragleave={() => (rowOver = null)}
                    ondrop={(e) => {
                      e.preventDefault();
                      rowOver = null;
                      if (paneDrag.current) paneDrag.drop(p.id, { tabId: tab.id });
                    }}
                    ondragend={(e) => {
                      if (rowDrag && droppedOutside(e)) void detachTab(p.id, tab.id);
                      rowDrag = null;
                      rowOver = null;
                    }}
                  >
                    {#if st}<StateIcon state={st} />{:else}<Icon name={tabIcon(tab)} size={16} />{/if}
                    <span class="name">{text}</span>
                    {#if st === 'working' || st === 'needs'}
                      <span class="time k-num"
                        >{elapsed(clock.now - (clock.since.get(`${p.id}/${tab.id}`)?.at ?? clock.now))}</span
                      >
                    {/if}
                  </button>
                </li>
              {/each}
              {#if bg.length}
                <!-- Live sessions with no tab (#452). -->
                <li>
                  <button
                    type="button"
                    data-nav
                    class="item tab-row"
                    aria-expanded={!!openBg[p.id]}
                    data-testid="sidebar-background"
                    data-project-id={p.id}
                    onclick={() => (openBg[p.id] = !openBg[p.id])}
                  >
                    <Icon name={ICON_FOR.background} size={16} />
                    <span class="name">{t('{n} in background', { n: bg.length })}</span>
                  </button>
                </li>
                {#if openBg[p.id]}
                  {#each bg as s (s.id)}
                    {@const st = stateOf(s)}
                    <li>
                      <button
                        type="button"
                        data-nav
                        class="item tab-row sub"
                        data-testid="sidebar-background-row"
                        data-session-id={s.id}
                        onclick={() => openRow({ project: p.id, tab: null, session: s })}
                      >
                        {#if s.kind.type === 'claude'}<StateIcon state={st} />{:else}<Icon
                            name={sessionIcon(s.kind)}
                            size={16}
                          />{/if}
                        <span class="name">{sessionTitle(s)}</span>
                      </button>
                    </li>
                  {/each}
                {/if}
              {/if}
            </ul>
          {/if}
        </section>
      {/each}
    </div>

    <div class="footer" data-testid="sidebar-footer">
      {#if usage}
        <span
          class="note k-num"
          data-testid="sidebar-usage"
          title={t('Live Claude processes / claude.max_live, and work items waiting for a slot')}
          ><Icon name={ICON_FOR.usage} size={16} /><span class="name">{usage}</span></span
        >
      {/if}
      {#if settings.pendingRestart.length > 0}
        <span class="note warn" data-testid="sidebar-restart" title={t('Some settings need a restart')}
          >{t('Restart needed')}</span
        >
      {/if}
      {#if updates.banner}
        <button
          type="button"
          class="item"
          data-testid="sidebar-update"
          title={t('Kelta {version} is installed. Restart to use it.', { version: updates.banner })}
          onclick={() => void dispatch('app.restart')}
          ><Icon name={ICON_FOR.restart} size={16} /><span class="name">{t('Update ready · Restart')}</span
          ></button
        >
      {/if}
      <IconButton
        icon={ICON_FOR.settings}
        label={t('Settings')}
        chord={chordFor('settings.open')}
        active={ui.settings !== null}
        data-testid="sidebar-settings"
        class="footer-gear"
        onclick={() => void dispatch('settings.open')}
      />
    </div>
  </div>

  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="edge"
    class:dragging
    role="separator"
    aria-label={t('Sidebar width')}
    aria-orientation="vertical"
    aria-valuenow={sidebar.width}
    aria-valuemin={SIDEBAR_MIN}
    aria-valuemax={SIDEBAR_MAX}
    tabindex="0"
    data-testid="sidebar-edge"
    onpointerdown={onEdgeDown}
    onpointermove={onEdgeMove}
    onpointerup={onEdgeUp}
    onpointercancel={onEdgeUp}
    onkeydown={onEdgeKey}
  ></div>
</nav>

{#if rowMenu}
  {@const target = rowMenu}
  <Menu
    items={rowMenuItems(target.tab, target.session)}
    x={rowMenu.x}
    y={rowMenu.y}
    label={t('Row actions')}
    onselect={(id) => onRowMenu(target.project, target.tab, id, target.session)}
    onclose={() => (rowMenu = null)}
  />
{/if}

{#if menu}
  {@const target = menu.project}
  <Menu
    items={menuItems(target)}
    x={menu.x}
    y={menu.y}
    label={t('Project actions')}
    onselect={(id) => void onMenu(target, id)}
    onclose={() => (menu = null)}
  />
{/if}

<style>
  /* The sign panel: dark in both themes (§6.2), so the state marks and the chrome take the dark values here. */
  .sidebar {
    --k-state-working: var(--k-sign-working);
    --k-state-needs: var(--k-sign-needs);
    --k-state-done: var(--k-sign-done);
    --k-state-failed: var(--k-sign-failed);
    --k-state-idle: var(--k-sign-idle);
    --k-fg-chrome: var(--k-sign-ink-2);
    --k-bg-hover: var(--k-sign-hover);
    --k-fg: var(--k-sign-ink);
    /* Focus and accent are ink-1, near-black on the light theme, so the dark panel re-points them. */
    --k-focus: var(--k-sign-ink);
    --k-accent: var(--k-sign-ink);
    /* Between consecutive rows; below the 4px scale on purpose (#626). Bigger gaps subtract it from their margin. */
    --row-gap: 2px;
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    /* never wider than 30% of the window; the saved width is kept */
    width: min(var(--w), 30vw);
    background: var(--k-sign);
    color: var(--k-sign-ink);
    font-size: 13px;
    border-right: 1px solid var(--k-line);
  }

  .body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: var(--row-gap);
    padding: var(--k-s3) var(--k-s3) var(--k-s4);
    min-height: 0;
    overflow-y: auto;
  }

  /* Rows keep their 32px when the window is short: only .scroll shrinks, then .body scrolls. */
  .body > :not(.scroll) {
    flex-shrink: 0;
  }

  button {
    font: inherit;
  }

  .item {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    width: 100%;
    height: var(--k-h-sidebar-row);
    padding: 0 var(--k-s3);
    border: 0;
    border-radius: var(--k-r-control);
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }

  .item:hover {
    background: var(--k-sign-hover);
  }

  .item.active {
    background: var(--k-sign-selected);
  }

  .item:focus-visible,
  .edge:focus-visible {
    outline: 2px solid var(--k-focus);
    outline-offset: 1px;
  }

  /* The scroller would clip the ring of a full-width row. */
  .item:focus-visible {
    outline-offset: -2px;
  }

  .new {
    background: var(--k-sign-primary);
    color: var(--k-sign-primary-ink);
    margin-bottom: calc(var(--k-s2) - var(--row-gap));
  }

  .new:hover {
    background: var(--k-sign-primary);
    filter: brightness(0.92);
  }

  .caption-text {
    margin: calc(var(--k-s5) - var(--row-gap)) var(--k-s3) calc(var(--k-s2) - var(--row-gap));
    color: var(--k-sign-ink-2);
  }

  .caption {
    font-weight: 600;
  }

  .caption.over {
    box-shadow: 0 -2px 0 0 var(--k-accent);
  }

  .chip {
    flex: none;
    width: 4px;
    height: 14px;
    border-radius: 1px;
    background: var(--project-color);
  }

  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .time,
  .badge {
    color: var(--k-sign-ink-2);
  }

  .badge.needs {
    color: var(--k-sign-needs);
  }

  .badge.failed {
    color: var(--k-sign-failed);
  }

  /* In a window too short for everything, the list keeps two rows and .body scrolls. */
  .scroll {
    flex: 1;
    min-height: calc(2 * var(--k-h-sidebar-row));
    overflow: auto;
  }

  /* Padding, not margin: the gap between groups is part of the drop target and its ring. */
  .group + .group {
    padding-top: var(--k-s3);
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: var(--row-gap);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  /* On the first row, not the list: a project with no rows renders an empty ul that must add nothing. */
  ul > li:first-child {
    margin-top: var(--row-gap);
  }

  /* Tabs hang under the project name: their icon starts where the name does (12 + 4 chip + 8 gap). */
  .tab-row {
    padding-left: var(--k-s5);
  }

  /* Background sessions line up with the tab titles. */
  .tab-row.sub {
    padding-left: calc(var(--k-s5) * 2);
  }

  /* A dragged pane lands in this tab, or in a new tab of this group. */
  li.pane-over,
  .group.pane-target {
    border-radius: var(--k-r-control);
    box-shadow: inset 0 0 0 2px var(--k-accent);
  }

  .footer {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--row-gap);
    padding-top: var(--k-s3);
  }

  /* The gear's icon lines up with the row icons: the row's 12px padding, not a centred 32px box.
     The extra class lifts this above IconButton's own rule so it wins whatever the CSS chunk order. */
  .footer :global(.k-icon-button.footer-gear) {
    width: auto;
    padding: 0 var(--k-s3);
  }

  .note {
    display: flex;
    align-items: center;
    gap: var(--k-s2);
    width: 100%;
    height: var(--k-h-sidebar-row);
    padding: 0 var(--k-s3);
    color: var(--k-sign-ink-2);
    font-size: 12px;
  }

  .note.warn {
    color: var(--k-sign-needs);
  }

  .lights {
    flex: none;
    height: 32px;
  }

  /* The right edge: drag it, or ←/→ (Shift: bigger steps). */
  .edge {
    position: absolute;
    top: 0;
    bottom: 0;
    right: calc(var(--k-gutter-hit) / -2);
    z-index: 3;
    width: var(--k-gutter-hit);
    cursor: col-resize;
    touch-action: none;
  }

  .edge::after {
    content: '';
    position: absolute;
    inset: 0 auto 0 50%;
    width: 2px;
    transform: translateX(-50%);
    transition: background var(--k-duration-fast) var(--k-ease);
  }

  .edge:hover::after,
  .edge.dragging::after,
  .edge:focus-visible::after {
    background: var(--k-accent);
  }

  .edge:focus-visible {
    outline: none;
  }
</style>
