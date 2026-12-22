<script lang="ts">
  import { t } from '$lib/i18n/index.svelte';
  import { tabHeaderRegistry, type AnyComponent } from '$app/registry';
  import type { ProjectId, TabId } from '$lib/gen';
  import { activeTab, equalRatios, findTab, nodeAt, replaceAt, resizeGutter, updateTab } from '$lib/layout';
  import { layout } from '$lib/stores';
  import { Button, EmptyState, ErrorState, Spinner } from '$lib/ui';

  import { info } from '../views/work/info.svelte';
  import {
    applyZoom,
    dropTarget,
    drawnTree,
    layoutGeometry,
    type Drawn,
    type Gutter as GutterSpec,
  } from './geometry';
  import GutterView from './Gutter.svelte';
  import { lazyComponents } from './lazy.svelte';
  import { attachTab, detachTab, hasInfo } from './nav';
  import PaneHost from './PaneHost.svelte';
  import { paneDrag } from './paneDrag.svelte';

  interface Props {
    projectId: ProjectId;
    tabId?: TabId;
    embedded?: boolean;
    active?: boolean;
  }

  let { projectId, tabId, embedded = false, active = true }: Props = $props();

  const current = $derived(layout.get(projectId));
  const failure = $derived(layout.errors[projectId] ?? null);
  const tab = $derived(current ? (tabId ? findTab(current, tabId) : activeTab(current)) : null);
  const drawn = $derived<Drawn>(
    tab
      ? drawnTree(tab.root, (p) => embedded && p.content.kind === 'work_item')
      : { root: null, src: new Map() },
  );
  const geometry = $derived(
    drawn.root ? applyZoom(layoutGeometry(drawn.root), tab?.zoomed_pane ?? null) : { panes: [], gutters: [] },
  );

  const drawnHas = (id: string | null | undefined): boolean => geometry.panes.some((p) => p.pane.id === id);
  const zoomedId = $derived(drawnHas(tab?.zoomed_pane) ? tab!.zoomed_pane : null);
  const focusedId = $derived(drawnHas(tab?.focused_pane) ? tab!.focused_pane : geometry.panes[0]?.pane.id);

  let width = $state(0);
  let height = $state(0);

  const HeaderComponent = $derived(lazyComponents.get('tabheader:work').component as AnyComponent | null);
  const InfoComponent = $derived(lazyComponents.get('tabheader:info').component as AnyComponent | null);

  $effect(() => {
    if (!current && !failure) void layout.ensure(projectId).catch(() => {});
  });

  $effect(() => {
    if (!embedded && tab?.work_item_id) lazyComponents.ensure('tabheader:work', tabHeaderRegistry.work);
    if (tab && info.isOpen(tab.id)) lazyComponents.ensure('tabheader:info', tabHeaderRegistry.info);
  });

  const dragging = $derived(paneDrag.current?.projectId === projectId ? paneDrag.current : null);

  function dragOver(e: DragEvent): void {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const shown = geometry.panes.filter((p) => !zoomedId || p.pane.id === zoomedId);
    const hit = dropTarget(shown, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
    paneDrag.over =
      hit && hit.pane.id !== dragging?.paneId
        ? { paneId: hit.pane.id, zone: hit.zone, area: hit.area }
        : null;
    if (paneDrag.over) e.preventDefault();
  }

  function drop(e: DragEvent): void {
    e.preventDefault();
    const over = paneDrag.over;
    if (over && tab) paneDrag.drop(projectId, { tabId: tab.id, paneId: over.paneId, zone: over.zone });
    else paneDrag.end();
  }

  function ratioOf(g: GutterSpec): number {
    const node = drawn.root ? nodeAt(drawn.root, g.path) : null;
    return node && node.type === 'split' ? (node.ratios[g.index] ?? 0.5) : 0.5;
  }

  function resize(g: GutterSpec, delta: number): void {
    const tabId = tab?.id;
    const root = drawn.root;
    const at = drawn.src.get(g.path.join('.'));
    if (!tabId || !root || !at) return;
    const moved = nodeAt(resizeGutter(root, g.path, g.index, delta), g.path);
    if (!moved || moved.type !== 'split') return;
    layout.update(projectId, (l) =>
      updateTab(l, tabId, (t) => {
        const target = nodeAt(t.root, at.path);
        if (!target || target.type !== 'split') return t;
        const ratios =
          target.ratios.length === target.children.length
            ? [...target.ratios]
            : equalRatios(target.children.length);
        const total = at.keep.reduce((sum, i) => sum + (ratios[i] ?? 0), 0);
        at.keep.forEach((i, k) => (ratios[i] = (moved.ratios[k] ?? 0) * total));
        return { ...t, root: replaceAt(t.root, at.path, { ...target, ratios }) };
      }),
    );
  }
</script>

<svelte:window
  onkeydown={(e) => {
    if (e.key === 'Escape' && dragging) paneDrag.end();
  }}
/>

<div class="workspace" data-testid="workspace" data-project-id={projectId}>
  {#if failure && !current}
    <ErrorState
      error={failure}
      title={t('Could not load the layout')}
      onretry={() => layout.load(projectId).catch(() => {})}
    />
  {:else if !current}
    <div class="loading" aria-busy="true"><Spinner size={18} /></div>
  {:else if !tab}
    {null}
  {:else if tab.detached && embedded}
    <EmptyState
      icon="app-window"
      title={t('This tab is in its own window')}
      body={t('Its sessions keep running there. Closing that window brings the tab back here.')}
    >
      {#snippet actions()}
        <Button variant="primary" icon="app-window" onclick={() => detachTab(projectId, tab.id)}
          >{t('Show window')}</Button
        >
        <Button onclick={() => attachTab(projectId, tab.id)}>{t('Move back here')}</Button>
      {/snippet}
    </EmptyState>
  {:else}
    {#if !embedded && tab.work_item_id && HeaderComponent}
      <HeaderComponent {projectId} workItemId={tab.work_item_id} />
    {/if}
    <div class="body">
      <div class="panes" bind:clientWidth={width} bind:clientHeight={height} data-testid="panes">
        {#each geometry.panes as placed (placed.pane.id)}
          {@const zoomed = zoomedId === placed.pane.id}
          <PaneHost
            {projectId}
            tabId={tab.id}
            node={placed.pane}
            rect={placed.rect}
            visible={!zoomedId || zoomed}
            focused={active && focusedId === placed.pane.id}
            {zoomed}
            labelled={geometry.panes.length > 1}
          />
        {/each}
        {#each geometry.gutters as g (`${g.path.join('.')}:${g.index}`)}
          <GutterView
            gutter={g}
            areaWidth={width}
            areaHeight={height}
            value={ratioOf(g)}
            onresize={(d) => resize(g, d)}
          />
        {/each}
        {#if dragging}
          <div
            class="drop-layer"
            role="presentation"
            data-testid="pane-drop-layer"
            ondragover={dragOver}
            ondragleave={() => (paneDrag.over = null)}
            ondrop={drop}
          >
            {#if paneDrag.over}
              {@const a = paneDrag.over.area}
              <div
                class="drop-indicator"
                data-testid="pane-drop-indicator"
                data-zone={paneDrag.over.zone}
                style:left="{a.x * 100}%"
                style:top="{a.y * 100}%"
                style:width="{a.w * 100}%"
                style:height="{a.h * 100}%"
              ></div>
            {/if}
          </div>
        {/if}
      </div>
      {#if InfoComponent && info.isOpen(tab.id) && hasInfo(tab)}
        <InfoComponent {projectId} {tab} />
      {/if}
    </div>
  {/if}
</div>

<style>
  .workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }

  .body {
    position: relative;
    display: flex;
    flex: 1;
    min-height: 0;
  }

  .panes {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    background: var(--k-ground);
  }

  .drop-layer {
    position: absolute;
    inset: 0;
    z-index: 3;
  }

  .drop-indicator {
    position: absolute;
    box-sizing: border-box;
    border: 2px solid var(--k-accent);
    border-radius: var(--k-radius-screen);
    background: color-mix(in oklab, var(--k-accent) 18%, transparent);
    pointer-events: none;
  }

  .loading {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1;
    animation: k-show var(--k-duration) var(--k-ease) var(--k-delay-show) backwards;
  }
</style>
