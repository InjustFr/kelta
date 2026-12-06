<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { paneComponent, type AnyComponent } from '$app/registry';
  import type { PaneNode, Rect } from '$lib/layout';
  import type { ProjectId, TabId } from '$lib/gen';
  import { dispatch } from '$lib/actions';
  import { pluginEnable } from '$lib/ipc/commands';
  import { lampOf, plugins, sessions, settings, toasts, work } from '$lib/stores';
  import { Badge, Button, ErrorState, Icon, IconButton, Lamp, Menu, Spinner, type MenuItem } from '$lib/ui';

  import { prompts } from './confirm.svelte';
  import { detached } from './detached';
  import { ctxHot, itemCost, overBudget, usd } from './usage';
  import EmptyPane from './EmptyPane.svelte';
  import { lazyComponents } from './lazy.svelte';
  import { droppedOutside, paneDrag } from './paneDrag.svelte';
  import { chordFor, paneIcon, paneTitle, statusLabel } from './labels';
  import {
    attachTab,
    closePaneAndStop,
    detachPaneToWindow,
    focusPaneById,
    openContent,
    requestClosePane,
    splitFocused,
    toggleZoomFocused,
  } from './nav';

  interface Props {
    projectId: ProjectId;
    tabId: TabId;
    node: PaneNode;
    rect: Rect;
    visible: boolean;
    focused: boolean;
    zoomed: boolean;
  }

  let { projectId, tabId, node, rect, visible, focused, zoomed }: Props = $props();

  const content = $derived(node.content);
  const session = $derived(content.kind === 'terminal' ? sessions.get(content.session_id) : null);
  const loader = $derived(paneComponent(content.kind));
  const entry = $derived(lazyComponents.get(`pane:${content.kind}`));
  const Component = $derived(entry.component as AnyComponent | null);
  const hooksInactive = $derived(
    session?.kind.type === 'claude' && session.lifecycle === 'live' && session.claude?.hooks_active === false,
  );
  const status = $derived(session ? statusLabel(session.status) : '');
  const level = $derived(session ? lampOf(session.attention, session.status === 'working') : 'none');
  const usage = $derived(session?.claude?.usage ?? null);
  // The budget is per work item: compare the item's whole spend, else this session's.
  const overBudgetNow = $derived.by(() => {
    if (!session || !usage) return false;
    const item = session.work_item_id ? work.get(session.work_item_id) : null;
    const cost = item ? itemCost(item, sessions.all) : usage.cost_usd;
    return overBudget(cost, settings.value(projectId)?.claude.budget_usd);
  });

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
      items.push({ id: 'rename', label: t('Rename session…'), icon: 'pencil', separator: true });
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
      label: t('Close pane'),
      icon: 'x',
      separator: true,
      kbd: chordFor('pane.close'),
    });
    if (session) {
      items.push({ id: 'stop', label: t('Stop session and close'), icon: 'square', danger: true });
    }
    return items;
  }

  async function onMenu(id: string): Promise<void> {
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
      case 'rename': {
        if (!session) break;
        const name = await prompts.ask({ title: t('Rename session'), label: t('Name'), value: session.name });
        if (name && name.trim() && name !== session.name) {
          await sessions
            .rename(session.id, name.trim())
            .catch((err: unknown) => toasts.error(err, t('Rename failed')));
        }
        break;
      }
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
      case 'stop':
        await closePaneAndStop(projectId, tabId, node.id);
        break;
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
    <header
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
      <Icon name={paneIcon(content, session)} size={16} />
      <span class="title" data-testid="pane-title">{paneTitle(content, session)}</span>
      {#if status}
        <span class="status" data-testid="pane-status"
          >{#if level !== 'none'}<Lamp {level} label={status} />{:else}{status}{/if}</span
        >
      {/if}
      {#if usage}
        <span class="usage" data-testid="pane-usage"
          >{#if usage.context_pct !== null}<span
              class:hot={ctxHot(usage)}
              title={ctxHot(usage) ? t('Compacts soon') : t('Context window used')}
              >{t('ctx')} {Math.round(usage.context_pct)}%</span
            > ·
          {/if}<span
            class:over={overBudgetNow}
            title={overBudgetNow ? t('Over budget') : t('Spent by this session')}>{usd(usage.cost_usd)}</span
          >
          · +{usage.lines_added}/−{usage.lines_removed}</span
        >
      {/if}
      {#if hooksInactive}
        <span class="hooks" data-testid="hooks-badge"
          ><Badge
            tone="warn"
            title={t(
              "Kelta can't tell when Claude is working or waiting. Fix installs the Claude Code status hooks.",
            )}>{t('Live status off')}</Badge
          >
          <Button
            size="sm"
            variant="secondary"
            onclick={() => openContent(projectId, { content: { kind: 'diagnostics' }, placement: 'new_tab' })}
            >{t('Fix')}</Button
          ></span
        >
      {/if}
      <span class="spacer"></span>
      <span class="controls">
        <IconButton
          icon={zoomed ? 'minimize-2' : 'maximize-2'}
          label={zoomed ? t('Unzoom pane') : t('Zoom pane')}
          chord={chordFor('pane.zoom')}
          size="sm"
          onclick={() => {
            focus();
            toggleZoomFocused();
          }}
        />
        <IconButton
          icon="ellipsis"
          label={t('Pane menu')}
          size="sm"
          onclick={(e) => {
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            focus();
            menu = { x: r.left, y: r.bottom + 2 };
          }}
        />
        <span class="divider" aria-hidden="true"></span>
        <IconButton
          icon="x"
          label={t('Close pane')}
          chord={chordFor('pane.close')}
          size="sm"
          onclick={close}
          data-testid="pane-close"
        />
      </span>
    </header>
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

  /* Flush: no rim, no ring. Focus is the accent line across the header (#552). */
  .pane {
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    background: var(--k-well);
    overflow: hidden;
  }

  header {
    display: flex;
    align-items: center;
    gap: var(--k-space-3);
    height: var(--k-pane-header-height);
    flex: none;
    padding: 0 6px 0 10px;
    background: var(--k-bezel);
    box-shadow: inset 0 -1px 0 var(--k-border);
    color: var(--k-fg-chrome);
    font-size: var(--k-font-size-sm);
  }

  .pane.focused header {
    box-shadow:
      inset 0 2px 0 var(--k-accent),
      inset 0 -1px 0 var(--k-border);
  }

  /* Call light (section 4.4): tint plus a leading bar, focused or not (focus is the top line). */
  header.asks {
    --k-fg-subtle: var(--k-fg-muted);
    background: var(--k-lit);
    color: var(--k-fg);
    box-shadow:
      inset 3px 0 0 var(--k-lamp-needs-input),
      inset 0 -1px 0 var(--k-border);
  }

  .pane.focused header.asks {
    box-shadow:
      inset 0 2px 0 var(--k-accent),
      inset 3px 0 0 var(--k-lamp-needs-input),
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

  .status {
    display: inline-flex;
    align-items: center;
    min-width: 0;
    color: var(--k-fg-muted);
    white-space: nowrap;
  }

  .spacer {
    flex: 1;
  }

  .usage {
    overflow: hidden;
    min-width: 0;
    color: var(--k-fg-muted);
    font-size: var(--k-font-size-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .hot {
    color: var(--k-warn);
  }

  .over {
    color: var(--k-danger);
  }

  .hooks {
    display: inline-flex;
    align-items: center;
    gap: var(--k-space-3);
    flex: none;
  }

  .controls {
    display: inline-flex;
    align-items: center;
    flex: none;
  }

  .divider {
    width: 1px;
    height: 16px;
    margin: 0 var(--k-space-3);
    background: var(--k-border);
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
