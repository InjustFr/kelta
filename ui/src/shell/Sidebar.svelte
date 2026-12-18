<script lang="ts">
  import { dispatch } from '$lib/actions';
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId, SessionInfo, Tab } from '$lib/gen';
  import { layout, projects, sessions, settings, toasts, ui } from '$lib/stores';
  import { STATE_MARK, STATE_WORD } from '$lib/state';
  import { frames } from '$lib/terminal/raf';
  import { Icon, IconButton, LineSwatch, Menu, StateIcon, type MenuItem } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import SessionList from './SessionList.svelte';
  import { claudeSlots } from '../views/work/batch.svelte';
  import { canMakeWorkItem } from '../views/work/live';
  import { chordFor, tip } from './labels';
  import {
    activateProject,
    attachTab,
    detachTab,
    liveSessionsOfTab,
    railProjects,
    requestCloseTab,
    selectRow,
    sidebarRows,
    tabState,
    tabTitle,
  } from './nav';
  import { droppedOutside, paneDrag } from './paneDrag.svelte';
  import { focusPage, SIDEBAR_MAX, SIDEBAR_MIN, sidebar } from './sidebar-state.svelte';
  import { runStopItem, stopItems, type Anchor } from './stop.svelte';
  import { updates } from './updates.svelte';
  import { latestWindow } from './usage';

  const rows = $derived(sidebarRows());
  const titles = $derived(rows.map((r) => tabTitle(r.tab)));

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

  let rowMenu = $state<{
    project: ProjectId;
    tab: Tab;
    session: SessionInfo | null;
    x: number;
    y: number;
  } | null>(null);
  let listMenu = $state<{
    items: MenuItem[];
    x: number;
    y: number;
    onselect: (id: string) => void;
  } | null>(null);
  let rowDrag = $state<{ project: ProjectId; tab: string } | null>(null);
  let rowOver = $state<string | null>(null);
  let listOver = $state(false);

  async function closeProject(id: ProjectId): Promise<void> {
    const wasActive = projects.activeId === id;
    const beside = sidebar.onPage;
    try {
      await projects.close(id, false);
    } catch (err) {
      toasts.error(err, t('Project action failed'));
      return;
    }
    if (!wasActive) return;
    const next = railProjects()[0];
    if (!next) return;
    if (!beside) void activateProject(next.id);
    else
      try {
        await projects.activate(next.id);
      } catch (err) {
        toasts.error(err, t('Project action failed'));
      }
  }

  function rowMenuItems(project: ProjectId, tab: Tab, session: SessionInfo | null): MenuItem[] {
    return [
      { id: 'close', label: t('Close'), icon: 'x' },
      tab.detached
        ? { id: 'attach', label: t('Move back to main window'), icon: 'app-window' }
        : { id: 'detach', label: t('Move to new window'), icon: 'app-window' },
      ...(session && canMakeWorkItem(session)
        ? [{ id: 'make_work', label: t('Make this a work item'), icon: 'git-branch' }]
        : []),
      ...stopItems(session, true, false),
      ...(projects.byId(project)?.builtin
        ? []
        : [{ id: 'close_project', label: t('Close project'), icon: 'x', separator: true }]),
    ];
  }

  function onRowMenu(
    project: ProjectId,
    tab: Tab,
    id: string,
    session: SessionInfo | null,
    at: Anchor,
  ): void {
    if (session && runStopItem(id, session.id, at)) return;
    if (id === 'make_work' && session) void dispatch('session.make_work', { session_id: session.id });
    else if (id === 'close') void requestCloseTab(project, tab.id);
    else if (id === 'detach') void detachTab(project, tab.id);
    else if (id === 'attach') void attachTab(project, tab.id);
    else if (id === 'close_project') void closeProject(project);
  }

  function isFront(project: ProjectId, tabId: string): boolean {
    return (
      !ui.view && !ui.settings && projects.activeId === project && layout.get(project)?.active_tab === tabId
    );
  }

  let nav = $state<HTMLElement>();
  const onPage = $derived(sidebar.onPage);
  $effect(() => {
    if (!sidebar.overlay) return;
    (
      nav?.querySelector<HTMLElement>('[aria-current="page"]') ??
      nav?.querySelector<HTMLElement>('[data-nav]')
    )?.focus();
  });
  let dragging = $state(false);
  let dragX = 0;
  const dragKey = {};

  function onEdgeDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragX = sidebar.width;
    dragging = true;
  }

  function onEdgeMove(e: PointerEvent): void {
    if (!dragging || !nav) return;
    dragX = e.clientX - nav.getBoundingClientRect().left;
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

  function onNavKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && sidebar.onPage) {
      e.preventDefault();
      sidebar.overlay = false;
      focusPage();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = [...nav!.querySelectorAll<HTMLElement>('[data-nav]')];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    e.preventDefault();
    items[Math.max(0, Math.min(items.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)))]?.focus();
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<nav
  class="sidebar"
  class:overlay={sidebar.overlay}
  class:beside={onPage}
  aria-label={onPage ? t('Sessions') : t('Sidebar')}
  data-testid="sidebar"
  style:--w="{sidebar.width}px"
  bind:this={nav}
  onkeydown={onNavKey}
>
  <div class="body">
    {#if onPage}
      <SessionList {closeProject} onmenu={(m) => (listMenu = m)} />
    {:else}
      <ul
        class="scroll"
        class:pane-target={listOver && paneDrag.current}
        data-testid="sidebar-list"
        ondragover={(e) => {
          if (!paneDrag.current) return;
          listOver = !e.defaultPrevented; // a row took it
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
      >
        {#each rows as r, i (`${r.project}/${r.tab.id}`)}
          {@const p = projects.byId(r.project)}
          {@const st = tabState(r.tab)}
          {@const text = tabTitle(r.tab)}
          {@const twin = titles.indexOf(text) !== titles.lastIndexOf(text)}
          {@const active = isFront(r.project, r.tab.id)}
          <li
            class:pane-over={rowOver === r.tab.id && paneDrag.current && paneDrag.current.tabId !== r.tab.id}
          >
            <button
              type="button"
              data-nav
              class="item"
              class:active
              title={i < 9 ? tip(`${p?.name} › ${text}`, `project.goto.${i + 1}`) : `${p?.name} › ${text}`}
              aria-label={st
                ? t('{title}, {project}, {state}', {
                    title: text,
                    project: p?.name ?? '',
                    state: t(STATE_WORD[st]),
                  })
                : t('{title}, {project}', { title: text, project: p?.name ?? '' })}
              aria-current={active ? 'page' : undefined}
              data-testid="sidebar-tab"
              data-project-id={r.project}
              data-tab-id={r.tab.id}
              data-work-id={r.tab.work_item_id ?? undefined}
              data-state={st ?? undefined}
              draggable="true"
              onclick={() => selectRow(r.project, r.tab.id)}
              onauxclick={(e) => {
                if (e.button !== 1) return;
                e.preventDefault();
                void requestCloseTab(r.project, r.tab.id);
              }}
              onmousedown={(e) => {
                if (e.button === 1) e.preventDefault(); // no autoscroll on middle click
              }}
              oncontextmenu={(e) => {
                e.preventDefault();
                rowMenu = {
                  project: r.project,
                  tab: r.tab,
                  session: liveSessionsOfTab(r.tab).find((s) => s.kind.type === 'claude') ?? null,
                  x: e.clientX,
                  y: e.clientY,
                };
              }}
              ondragstart={(e) => {
                rowDrag = { project: r.project, tab: r.tab.id };
                e.dataTransfer?.setData('text/plain', r.tab.id);
              }}
              ondragover={(e) => {
                if (paneDrag.current?.projectId !== r.project) return;
                e.preventDefault();
                rowOver = r.tab.id;
              }}
              ondragleave={() => (rowOver = null)}
              ondrop={(e) => {
                // A foreign project's pane bubbles to the list, which opens it in a new tab of its own project.
                if (paneDrag.current?.projectId !== r.project) return;
                e.preventDefault();
                rowOver = null;
                paneDrag.drop(r.project, { tabId: r.tab.id });
              }}
              ondragend={(e) => {
                if (rowDrag && droppedOutside(e)) void detachTab(r.project, r.tab.id);
                rowDrag = null;
                rowOver = null;
              }}
            >
              <LineSwatch color={p?.color} />
              <span class="name">{text}</span>
              {#if twin}<span class="project" data-testid="sidebar-tab-project">{p?.name}</span>{/if}
              {#if st}<span class="status" data-testid="sidebar-tab-status" data-mark={STATE_MARK[st]}
                  ><StateIcon state={st} label /></span
                >{/if}
            </button>
          </li>
        {/each}
      </ul>
    {/if}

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

{#if listMenu}
  <Menu
    items={listMenu.items}
    x={listMenu.x}
    y={listMenu.y}
    label={t('Row actions')}
    onselect={listMenu.onselect}
    onclose={() => (listMenu = null)}
  />
{/if}

{#if rowMenu}
  {@const target = rowMenu}
  <Menu
    items={rowMenuItems(target.project, target.tab, target.session)}
    x={rowMenu.x}
    y={rowMenu.y}
    label={t('Row actions')}
    onselect={(id) => onRowMenu(target.project, target.tab, id, target.session, target)}
    onclose={() => (rowMenu = null)}
  />
{/if}

<style>
  .sidebar {
    --k-state-working: var(--k-sign-working);
    --k-state-needs: var(--k-sign-needs);
    --k-state-done: var(--k-sign-done);
    --k-state-failed: var(--k-sign-failed);
    --k-state-idle: var(--k-sign-idle);
    --k-fg-chrome: var(--k-sign-ink-2);
    --k-bg-hover: var(--k-sign-hover);
    --k-fg: var(--k-sign-ink);
    --k-focus: var(--k-sign-ink);
    --k-accent: var(--k-sign-ink);
    --row-gap: 2px;
    position: relative;
    flex: none;
    display: flex;
    flex-direction: column;
    min-height: 0;
    width: min(var(--w), 30vw);
    background: var(--k-sign);
    color: var(--k-sign-ink);
    font-size: 13px;
    border-right: 1px solid var(--k-line);
  }

  .sidebar.beside {
    width: min(var(--w), 30vw, calc(100vw - 1100px));
  }

  .sidebar.overlay {
    position: absolute;
    inset: 0 auto 0 0;
    z-index: var(--k-z-drawer);
    width: min(var(--w), 30vw);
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

  .body > :not(.scroll) {
    flex-shrink: 0;
  }

  button {
    font: inherit;
  }

  .sidebar :global(.item) {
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

  .sidebar :global(.item:hover) {
    background: var(--k-sign-hover);
  }

  .sidebar :global(.item.active) {
    background: var(--k-sign-selected);
  }

  @media (forced-colors: active) {
    .sidebar :global(.item[aria-current='page']) {
      outline: 2px solid Highlight;
      outline-offset: -2px;
    }
  }

  .sidebar :global(.item:focus-visible),
  .edge:focus-visible {
    outline: 2px solid var(--k-focus);
    outline-offset: 1px;
  }

  .sidebar :global(.item:focus-visible) {
    outline-offset: -2px;
  }

  .sidebar :global(.name) {
    flex: 1;
    min-width: 6ch;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .status {
    color: var(--k-sign-ink-2);
  }

  .status[data-mark='needs'] {
    color: var(--k-sign-needs);
  }

  .status[data-mark='failed'] {
    color: var(--k-sign-failed);
  }

  .project {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 35%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--k-sign-ink-2);
  }

  .sidebar :global(.scroll) {
    flex: 1;
    min-height: calc(2 * var(--k-h-sidebar-row));
    overflow: auto;
  }

  .sidebar :global(ul) {
    display: flex;
    flex-direction: column;
    gap: var(--row-gap);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li.pane-over,
  .scroll.pane-target {
    border-radius: var(--k-r-control);
    box-shadow: inset 0 0 0 2px var(--k-accent);
  }
  @media (forced-colors: active) {
    li.pane-over,
    .scroll.pane-target {
      outline: 2px dashed Highlight;
      outline-offset: -2px;
    }
  }

  .footer {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--row-gap);
    padding-top: var(--k-s3);
  }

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
    color: var(--k-sign-ink);
  }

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
