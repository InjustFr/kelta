<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { paneComponent, type AnyComponent } from '$app/registry';
  import type { PaneNode, Rect } from '$lib/layout';
  import type { ProjectId, TabId } from '$lib/gen';
  import { dispatch } from '$lib/actions';
  import { pluginEnable } from '$lib/ipc/commands';
  import { lampOf, plugins, projects, sessions, toasts } from '$lib/stores';
  import { stateOf } from '$lib/state';
  import { stateClock } from '$lib/ui/stateClock.svelte';
  import { resolveProjectColor } from '$lib/theme';
  import { Button, ErrorState, Icon, IconButton, Menu, Spinner, StateIcon, type MenuItem } from '$lib/ui';

  import { detached } from './detached';
  import EmptyPane from './EmptyPane.svelte';
  import { lazyComponents } from './lazy.svelte';
  import { droppedOutside, paneDrag } from './paneDrag.svelte';
  import { chordFor, paneIcon, paneTitle } from './labels';
  import {
    attachTab,
    detachPaneToWindow,
    focusPaneById,
    renameSession,
    requestClosePane,
    restartSession,
    splitFocused,
    toggleZoomFocused,
  } from './nav';
  import { runStopItem, stopItems } from './stop.svelte';

  interface Props {
    projectId: ProjectId;
    tabId: TabId;
    node: PaneNode;
    rect: Rect;
    visible: boolean;
    focused: boolean;
    zoomed: boolean;
    /** Two or more panes in the tab: the pane shows its label row. */
    labelled: boolean;
  }

  let { projectId, tabId, node, rect, visible, focused, zoomed, labelled }: Props = $props();

  const content = $derived(node.content);
  const session = $derived(content.kind === 'terminal' ? sessions.get(content.session_id) : null);
  // A silent session emits nothing: the clock re-evaluates its state (Stalled) at render.
  const now = () => clock.now; // the closure defers the read until the clock exists
  const paneState = $derived(session ? stateOf(session, now()) : null);
  const clock = stateClock(() => (session ? [[session.id, paneState] as const] : []));
  const loader = $derived(paneComponent(content.kind));
  const entry = $derived(lazyComponents.get(`pane:${content.kind}`));
  const Component = $derived(entry.component as AnyComponent | null);
  const level = $derived(session ? lampOf(session.attention, session.status === 'working') : 'none');

  let menu = $state<{ x: number; y: number } | null>(null);
  let boundaryKey = $state(0);

  $effect(() => {
    if (loader) lazyComponents.ensure(`pane:${content.kind}`, loader);
  });

  function focus(): void {
    if (!focused) focusPaneById(projectId, tabId, node.id);
  }

  function close(): void {
    void requestClosePane(projectId, tabId, node.id);
  }

  function menuItems(): MenuItem[] {
    const items: MenuItem[] = [
      { id: 'right', label: t('Split right'), icon: 'columns-2', kbd: chordFor('pane.split_right') },
      { id: 'down', label: t('Split down'), icon: 'rows-2', kbd: chordFor('pane.split_down') },
      {
        id: 'zoom',
        label: zoomed ? t('Unzoom') : t('Zoom'),
        icon: zoomed ? 'minimize-2' : 'maximize-2',
        kbd: chordFor('pane.zoom'),
      },
      detached
        ? { id: 'window', label: t('Move back to main window'), icon: 'app-window', separator: true }
        : {
            id: 'window',
            label: t('Move to new window'),
            icon: 'app-window',
            separator: true,
            kbd: chordFor('pane.detach'),
          },
    ];
    if (session) {
      items.push({ id: 'rename', label: t('Rename'), icon: 'pencil', separator: true });
      items.push({ id: 'restart', label: t('Restart'), icon: 'refresh-cw' });
      items.push(...stopItems(session, true));
    }
    if (content.kind === 'terminal') {
      items.push(
        { id: 'font', label: t('Font size…'), icon: 'a-large-small', separator: true },
        { id: 'lines', label: t('Lines kept…'), icon: 'scroll-text' },
        { id: 'terminal-settings', label: t('Terminal settings'), icon: 'settings' },
      );
    }
    items.push({
      id: 'close',
      label: t('Close'),
      icon: 'x',
      separator: true,
      kbd: chordFor('pane.close'),
    });
    return items;
  }

  async function onMenu(id: string): Promise<void> {
    const at = menu ?? { x: 0, y: 0 }; // read before the first await: Menu closes right after onselect
    focus();
    switch (id) {
      case 'right':
        await splitFocused('row');
        break;
      case 'down':
        await splitFocused('column');
        break;
      case 'zoom':
        toggleZoomFocused();
        break;
      case 'window':
        await (detached ? attachTab(projectId, tabId) : detachPaneToWindow(projectId, tabId, node.id));
        break;
      case 'rename':
        if (session) await renameSession(session);
        break;
      case 'restart':
        if (session) await restartSession(session);
        break;
      case 'font':
        await dispatch('settings.open', { key: 'terminal.font_size' });
        break;
      case 'lines':
        // terminal.scrollback.<kind>: shell | claude | editor | tool | setup | custom, as SessionKind
        await dispatch('settings.open', { key: `terminal.scrollback.${session?.kind.type ?? 'shell'}` });
        break;
      case 'terminal-settings':
        await dispatch('settings.open', { section: 'terminal' });
        break;
      case 'close':
        close();
        break;
      default:
        if (session) runStopItem(id, session.id, at);
    }
  }

  function pluginId(): string | null {
    return content.kind === 'plugin_screen' ? content.plugin_id : null;
  }

  async function disablePlugin(): Promise<void> {
    const id = pluginId();
    if (!id) return;
    try {
      await pluginEnable({ id, enabled: false });
      await plugins.load();
      close();
    } catch (err) {
      toasts.error(err, t('Disabling the plugin failed'));
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="slot"
  class:hidden={!visible}
  class:edge-l={rect.x > 0}
  class:edge-t={rect.y > 0}
  style:left="{rect.x * 100}%"
  style:top="{rect.y * 100}%"
  style:width="{rect.w * 100}%"
  style:height="{rect.h * 100}%"
  data-testid="pane"
  data-pane-id={node.id}
  data-pane-kind={content.kind}
  data-focused={focused}
  data-zoomed={zoomed}
  onpointerdowncapture={focus}
>
  <section class="pane" class:focused aria-label={paneTitle(content, session)}>
    {#if labelled}
      <header
        style:--project-color={resolveProjectColor(projects.byId(projectId)?.color)}
        class:asks={level === 'needs_input'}
        draggable="true"
        data-testid="pane-header"
        ondragstart={(e) => {
          paneDrag.start(projectId, { tabId, paneId: node.id });
          e.dataTransfer?.setData('text/plain', node.id);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        }}
        ondragend={(e) => {
          // Still dragging: no drop target took it.
          const out = paneDrag.current?.paneId === node.id && !detached && droppedOutside(e);
          paneDrag.end();
          if (out) void detachPaneToWindow(projectId, tabId, node.id);
        }}
        oncontextmenu={(e) => {
          e.preventDefault();
          focus();
          menu = { x: e.clientX, y: e.clientY };
        }}
        ondblclick={toggleZoomFocused}
      >
        <Icon name={paneIcon(content, session)} size={14} />
        <span class="title" data-testid="pane-title">{paneTitle(content, session)}</span>
        {#if session && paneState && (session.kind.type === 'claude' || paneState === 'failed')}
          <StateIcon state={paneState} size={14} />
        {/if}
      </header>
    {:else}
      <!-- A one-pane tab draws no header: the pane menu stays reachable from a corner button (UX audit 11). -->
      <IconButton
        class="corner"
        icon="ellipsis"
        size="sm"
        label={t('Pane actions')}
        data-testid="pane-menu-button"
        onclick={(e) => {
          focus();
          const r = e.currentTarget.getBoundingClientRect();
          menu = { x: r.left, y: r.bottom };
        }}
      />
    {/if}
    <div class="body">
      {#key boundaryKey}
        <svelte:boundary onerror={(e) => console.error(`[kelta] pane ${content.kind} crashed`, content, e)}>
          {#if content.kind === 'empty'}
            <EmptyPane onclose={close} />
          {:else if Component}
            <Component {projectId} {tabId} paneId={node.id} {content} {visible} {focused} />
          {:else if entry.error}
            <ErrorState
              error={entry.error}
              title={t('Could not load this view')}
              onretry={() => {
                lazyComponents.reset(`pane:${content.kind}`);
                if (loader) lazyComponents.ensure(`pane:${content.kind}`, loader);
              }}
            />
          {:else}
            <div class="loading" aria-busy="true"><Spinner size={16} /></div>
          {/if}
          {#snippet failed(error)}
            <ErrorState
              error={error instanceof Error ? error : String(error)}
              title={pluginId()
                ? t('Plugin {id} stopped working', { id: pluginId() ?? '' })
                : t('This pane crashed')}
              onretry={pluginId() ? undefined : () => boundaryKey++}
            >
              {#snippet actions()}
                {#if pluginId()}
                  <Button icon="refresh-cw" onclick={() => boundaryKey++}>{t('Reload screen')}</Button>
                  <Button variant="danger" onclick={disablePlugin}>{t('Disable plugin')}</Button>
                {/if}
                <Button onclick={close}>{t('Close pane')}</Button>
              {/snippet}
            </ErrorState>
          {/snippet}
        </svelte:boundary>
      {/key}
    </div>
  </section>
</div>

{#if menu}
  <Menu
    items={menuItems()}
    x={menu.x}
    y={menu.y}
    label={t('Pane actions')}
    onselect={(id) => void onMenu(id)}
    onclose={() => (menu = null)}
  />
{/if}

<style>
  .slot {
    position: absolute;
    min-width: 0;
    min-height: 0;
  }

  /* One hairline per shared edge: borders snap to device pixels, so the line stays crisp at 1x and 2x.
     A zoomed pane sits at 0,0 and has none. */
  .slot.edge-l {
    border-left: 1px solid var(--k-border);
  }

  .slot.edge-t {
    border-top: 1px solid var(--k-border);
  }

  .slot.hidden {
    display: none;
  }

  .pane :global(.corner) {
    position: absolute;
    top: var(--k-space-1);
    right: 12px;
    z-index: 2;
    opacity: 0;
    pointer-events: none; /* invisible: clicks reach the pane */
  }

  .slot:hover :global(.corner),
  .pane :global(.corner:focus-visible) {
    opacity: 1;
    pointer-events: auto;
  }

  /* Flush: no rim, no ring. Focus is the project-colour line across the label row (#552, #576). */
  .pane {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    background: var(--k-ground);
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--k-space-2);
    height: var(--k-pane-header-height);
    flex: none;
    padding: 0 var(--k-space-2);
    background: var(--k-sunken);
    box-shadow: inset 0 -1px 0 var(--k-border);
    color: var(--k-fg-chrome);
    font-size: var(--k-font-size-xs);
  }

  .pane.focused header {
    box-shadow:
      inset 0 2px 0 var(--project-color, var(--k-accent)),
      inset 0 -1px 0 var(--k-border);
  }

  /* Call light (section 4.4): the needs tint, focused or not (focus is the top line). */
  header.asks {
    --k-fg-subtle: var(--k-fg-muted);
    background: var(--k-state-needs-tint);
    color: var(--k-fg);
    box-shadow: inset 0 -1px 0 var(--k-border);
  }

  .pane.focused header.asks {
    box-shadow:
      inset 0 2px 0 var(--project-color, var(--k-accent)),
      inset 0 -1px 0 var(--k-border);
  }

  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--k-fg-muted);
    font-weight: var(--k-weight-medium);
  }

  .pane.focused .title {
    color: var(--k-fg-strong);
    font-weight: var(--k-weight-strong);
  }

  .body {
    position: relative;
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
  }

  .loading {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    /* Skeleton only after --k-delay-show, 150 ms (ARCHITECTURE §12.2). */
    animation: k-show var(--k-duration) var(--k-ease) var(--k-delay-show) backwards;
  }
</style>
