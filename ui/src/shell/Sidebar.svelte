<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import type { ProjectId } from '$lib/gen';
  import { projects, sessions, settings, toasts } from '$lib/stores';
  import { frames } from '$lib/terminal/raf';
  import { Icon, Menu, type MenuItem } from '$lib/ui';
  import { ICON_FOR } from '$lib/ui/icons';

  import SessionList from './SessionList.svelte';
  import { claudeSlots } from '../views/work/batch.svelte';
  import { railProjects } from './nav';
  import { focusPage, SIDEBAR_MAX, SIDEBAR_MIN, sidebar } from './sidebar-state.svelte';
  import { latestWindow } from './usage';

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

  let listMenu = $state<{
    items: MenuItem[];
    x: number;
    y: number;
    onselect: (id: string) => void;
  } | null>(null);

  async function closeProject(id: ProjectId): Promise<void> {
    const wasActive = projects.activeId === id;
    try {
      await projects.close(id, false);
    } catch (err) {
      toasts.error(err, t('Project action failed'));
      return;
    }
    if (!wasActive) return;
    const next = railProjects()[0];
    if (!next) return;
    try {
      await projects.activate(next.id);
    } catch (err) {
      toasts.error(err, t('Project action failed'));
    }
  }

  let nav = $state<HTMLElement>();
  $effect(() => {
    if (!sidebar.overlay) return;
    (
      nav?.querySelector<HTMLElement>('[aria-current="page"]') ??
      nav?.querySelector<HTMLElement>('[data-nav]') ??
      nav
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
    if (e.key === 'Escape') {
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
  tabindex="-1"
  class="sidebar"
  class:overlay={sidebar.overlay}
  aria-label={t('Sessions')}
  data-testid="sidebar"
  style:--w="{sidebar.width}px"
  bind:this={nav}
  onkeydown={onNavKey}
>
  <div class="body">
    <SessionList {closeProject} onmenu={(m) => (listMenu = m)} />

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
    width: min(var(--w), 30vw, calc(100vw - 1100px));
    background: var(--k-sign);
    color: var(--k-sign-ink);
    font-size: 13px;
    border-right: 1px solid var(--k-line);
  }

  .sidebar:focus {
    outline: none;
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

  .footer {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--row-gap);
    padding-top: var(--k-s3);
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
